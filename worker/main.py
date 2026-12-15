import json
import logging
import os
import random
import time

import pika
from jsonschema import Draft202012Validator, FormatChecker

from application import CalculerEtPublierResultats
from publication import PublicationAvecPannes, PublicationJournal

EXCHANGE = "sondages.evenements"
ROUTING_KEY = "sondage.clos.v1"
QUEUE = "sondages.resultats.v1"
REJECTED = "sondages.resultats.v1.rejet"
RETRIES = (1000, 2000, 4000, 8000)
SCHEMA_PATH = os.environ.get("CONTRATS_DIR", "/contrats/evenements") + "/sondage-clos.schema.json"


def ouvrir():
    params = pika.URLParameters(os.getenv("AMQP_URL", "amqp://guest:guest@rabbitmq:5672/%2F"))
    params.heartbeat = 30
    while True:
        try:
            connection = pika.BlockingConnection(params)
            channel = connection.channel()
            channel.exchange_declare(exchange=EXCHANGE, exchange_type="topic", durable=True)
            channel.queue_declare(queue=REJECTED, durable=True)
            channel.queue_declare(queue=QUEUE, durable=True)
            channel.queue_bind(queue=QUEUE, exchange=EXCHANGE, routing_key=ROUTING_KEY)
            for attempt, delay in enumerate(RETRIES, start=1):
                retry_queue = f"{QUEUE}.retry.{attempt}"
                channel.queue_declare(queue=retry_queue, durable=True, arguments={
                    "x-message-ttl": delay,
                    "x-dead-letter-exchange": EXCHANGE,
                    "x-dead-letter-routing-key": ROUTING_KEY,
                })
            return connection, channel
        except pika.exceptions.AMQPError as exc:
            logging.error("RabbitMQ indisponible : %s ; nouvel essai dans 3 s", exc)
            time.sleep(3)


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    with open(SCHEMA_PATH, encoding="utf-8") as source:
        validator = Draft202012Validator(json.load(source), format_checker=FormatChecker())
    use_case = CalculerEtPublierResultats(PublicationAvecPannes(
        PublicationJournal(), float(os.getenv("TAUX_ECHEC", "0.3"))))
    while True:
        connection, channel = ouvrir()
        channel.basic_qos(prefetch_count=1)

        def traiter(ch, method, properties, body):
            try:
                event = json.loads(body)
                erreurs = list(validator.iter_errors(event))
                if erreurs:
                    raise ValueError("Contrat invalide: " + "; ".join(e.message for e in erreurs))
                if properties.message_id != event["evenementId"]:
                    raise ValueError("message_id différent de evenementId")
            except (ValueError, UnicodeDecodeError, json.JSONDecodeError) as exc:
                logging.error("message_rejete: %s", exc)
                ch.basic_publish("", REJECTED, body, pika.BasicProperties(
                    delivery_mode=2, content_type=properties.content_type,
                    message_id=properties.message_id, headers=properties.headers or {}))
                ch.basic_ack(method.delivery_tag)
                return
            try:
                attempt = int((properties.headers or {}).get("x-attempt", 1))
                use_case.executer(event)
                ch.basic_ack(method.delivery_tag)
            except Exception as exc:
                logging.exception("echec evenement=%s tentative=%s : %s", event["evenementId"], attempt, exc)
                if attempt >= 5:
                    ch.basic_publish("", REJECTED, body, pika.BasicProperties(
                        delivery_mode=2, content_type="application/json", message_id=event["evenementId"],
                        headers={"x-attempt": attempt}))
                    ch.basic_ack(method.delivery_tag)
                    logging.error("evenement en file de rejet après 5 tentatives : %s", event["evenementId"])
                    return
                next_attempt = attempt + 1
                delay_queue = f"{QUEUE}.retry.{next_attempt - 1}"
                delay = RETRIES[next_attempt - 2]
                ch.basic_publish("", delay_queue, body, pika.BasicProperties(
                    delivery_mode=2, content_type="application/json", message_id=event["evenementId"],
                    headers={"x-attempt": next_attempt, "x-retry-delay-ms": delay}))
                ch.basic_ack(method.delivery_tag)
                logging.warning("evenement=%s retry=%s delai=%sms", event["evenementId"], next_attempt, delay)

        channel.basic_consume(queue=QUEUE, on_message_callback=traiter, auto_ack=False)
        logging.info("worker à l'écoute sur %s", QUEUE)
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
