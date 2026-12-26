import { Buffer } from "node:buffer";
import { connect } from "amqplib";
import type { PublieurEvenements } from "../../application/ports";
import type { SondageClos } from "../../application/evenements/sondage-clos";
import type { SondagePublie } from "../../application/evenements/sondage-publie";

export const EXCHANGE = "sondages.evenements";
export const ROUTAGE = "sondage.clos.v1";
export const FILE_RESULTATS = "sondages.resultats.v1";
export const ROUTAGE_PUBLICATION = "sondage.publie.v1";
export const FILE_NOTIFICATIONS = "sondages.notifications.v1";

export class PublieurEvenementsRabbitmq implements PublieurEvenements {
  constructor(private readonly url: string) {}

  async publier(evenement: SondageClos | SondagePublie): Promise<void> {
    // Une connexion par publication : une panne ne laisse pas un canal périmé en cache.
    const connexion = await connect(this.url, { timeout: 5000 });
    connexion.on("error", () => { /* Le canal propage l'échec à la publication. */ });
    try {
      const canal = await connexion.createConfirmChannel();
      canal.on("error", () => { /* Le confirm en attente sera rejeté. */ });
      await canal.assertExchange(EXCHANGE, "topic", { durable: true });
      // La file doit exister même lorsque le worker est arrêté.
      await canal.assertQueue(FILE_RESULTATS, { durable: true });
      await canal.bindQueue(FILE_RESULTATS, EXCHANGE, ROUTAGE);
      await canal.assertQueue(FILE_NOTIFICATIONS, { durable: true });
      await canal.bindQueue(FILE_NOTIFICATIONS, EXCHANGE, ROUTAGE_PUBLICATION);
      const routage = evenement.type === "SondageClos" ? ROUTAGE : ROUTAGE_PUBLICATION;
      let retourne = false;
      canal.on("return", () => { retourne = true; });
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Confirmation RabbitMQ expirée")), 10000);
        canal.publish(EXCHANGE, routage, Buffer.from(JSON.stringify(evenement)), {
          persistent: true, mandatory: true, contentType: "application/json",
          messageId: evenement.evenementId, type: evenement.type,
          headers: { "x-attempt": 1 },
        }, erreur => {
          clearTimeout(timer);
          if (erreur) reject(erreur);
          else if (retourne) reject(new Error("Événement non routé"));
          else resolve();
        });
      });
    } finally {
      await connexion.close().catch(() => undefined);
    }
  }
}
