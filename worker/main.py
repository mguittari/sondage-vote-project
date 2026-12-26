import json
import logging
import os
import random
import time

import pika
from jsonschema import Draft202012Validator, FormatChecker

from application import CalculerEtPublierResultats, NotifierPublication
from publication import NotificationJournal, PublicationAvecPannes, PublicationJournal
from registre import RegistreEvenementsPostgres

EXCHANGE = "sondages.evenements"
CONSUMERS = (
    ("SondageClos", "sondage.clos.v1", "sondages.resultats.v1", "sondage-clos.schema.json"),
    ("SondagePublie", "sondage.publie.v1", "sondages.notifications.v1", "sondage-publie.schema.json"),
)
RETRIES = (1000, 2000, 4000, 8000)
CONTRATS_DIR = os.environ.get("CONTRATS_DIR", "/contrats/evenements")


def ouvrir():
    params = pika.URLParameters(os.getenv("AMQP_URL", "amqp://guest:guest@rabbitmq:5672/%2F"))
    params.heartbeat = 30
    while True:
        try:
            connection = pika.BlockingConnection(params)
            channel = connection.channel()
            channel.exchange_declare(exchange=EXCHANGE, exchange_type="topic", durable=True)
            for _, routing_key, queue, _ in CONSUMERS:
                channel.queue_declare(queue=f"{queue}.rejet", durable=True)
                channel.queue_declare(queue=queue, durable=True)
                channel.queue_bind(queue=queue, exchange=EXCHANGE, routing_key=routing_key)
                for attempt, delay in enumerate(RETRIES, start=1):
                    channel.queue_declare(queue=f"{queue}.retry.{attempt}", durable=True, arguments={
                        "x-message-ttl": delay,
                        "x-dead-letter-exchange": EXCHANGE,
                        "x-dead-letter-routing-key": routing_key,
                    })
            return connection, channel
        except pika.exceptions.AMQPError as exc:
            logging.error("RabbitMQ indisponible : %s ; nouvel essai dans 3 s", exc)
            time.sleep(3)


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    validators = {}
    for event_type, _, _, schema_file in CONSUMERS:
        with open(f"{CONTRATS_DIR}/{schema_file}", encoding="utf-8") as source:
            validators[event_type] = Draft202012Validator(
                json.load(source), format_checker=FormatChecker())
    database_url = os.environ["DATABASE_URL"]
    registre = RegistreEvenementsPostgres(database_url)
    registre.preparer()
    usages = {
        "SondageClos": CalculerEtPublierResultats(PublicationAvecPannes(
            PublicationJournal(), float(os.getenv("TAUX_ECHEC", "0.3"))), registre),
        "SondagePublie": NotifierPublication(NotificationJournal(), registre),
    }
    while True:
        connection, channel = ouvrir()
        channel.basic_qos(prefetch_count=1)

        for event_type, _, queue, _ in CONSUMERS:
            rejected = f"{queue}.rejet"
            validator = validators[event_type]
            use_case = usages[event_type]

            def traiter(ch, method, properties, body, *, expected=event_type,
                       queue_name=queue, rejected_queue=rejected,
                       schema=validator, usage=use_case):
                try:
                    event = json.loads(body)
                    erreurs = list(schema.iter_errors(event))
                    if erreurs:
                        raise ValueError("Contrat invalide: " + "; ".join(e.message for e in erreurs))
                    if properties.message_id != event["evenementId"]:
                        raise ValueError("message_id différent de evenementId")
                    attempt = int((properties.headers or {}).get("x-attempt", 1))
                    if attempt < 1 or attempt > 5:
                        raise ValueError("x-attempt invalide")
                except (ValueError, UnicodeDecodeError, TypeError) as exc:
                    logging.error("message_rejete type=%s: %s", expected, exc)
                    ch.basic_publish("", rejected_queue, body, pika.BasicProperties(
                        delivery_mode=2, content_type=properties.content_type,
                        message_id=properties.message_id, headers=properties.headers or {}))
                    ch.basic_ack(method.delivery_tag)
                    return
                try:
                    usage.executer(event)
                    ch.basic_ack(method.delivery_tag)
                except Exception as exc:
                    logging.exception("echec evenement=%s tentative=%s : %s", event["evenementId"], attempt, exc)
                    if attempt >= 5:
                        destination = rejected_queue
                        headers = {"x-attempt": attempt}
                    else:
                        destination = f"{queue_name}.retry.{attempt}"
                        headers = {"x-attempt": attempt + 1, "x-retry-delay-ms": RETRIES[attempt - 1]}
                    ch.basic_publish("", destination, body, pika.BasicProperties(
                        delivery_mode=2, content_type="application/json", message_id=event["evenementId"],
                        headers=headers))
                    ch.basic_ack(method.delivery_tag)
                    logging.warning("evenement=%s destination=%s", event["evenementId"], destination)

            channel.basic_consume(queue=queue, on_message_callback=traiter, auto_ack=False)
            logging.info("worker à l'écoute sur %s", queue)
        try:
            channel.start_consuming()
        except (pika.exceptions.AMQPError, OSError) as exc:
            logging.error("Connexion RabbitMQ interrompue : %s", exc)
            try:
                connection.close()
            except pika.exceptions.AMQPError:
                pass


if __name__ == "__main__":
    main()
