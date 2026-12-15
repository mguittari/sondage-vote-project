import type { Sondage } from "../domain/sondage";
import type { SondageClos } from "./evenements/sondage-clos";
import type { SondagePublie } from "./evenements/sondage-publie";

export interface PublieurEvenements {
  publier(evenement: SondageClos | SondagePublie): Promise<void>;
}

export interface PositionCurseurSondage {
  debut: Date;
  id: string;
}

export interface CodecCurseurSondage {
  encoder(position: PositionCurseurSondage): string;
  /** Rejette un jeton invalide avec RequeteSondagesInvalide. */
  decoder(curseur: string): PositionCurseurSondage;
}

export interface SondageRepository {
  trouverParId(id: string): Promise<Sondage | null>;
  listerParAssociation(associationId: string, après: PositionCurseurSondage | undefined, limite: number): Promise<Sondage[]>;
  enregistrer(sondage: Sondage): Promise<void>;
}

export interface AssociationRepository {
  existe(id: string): Promise<boolean>;
}

export interface MembreRepository {
  appartientA(associationId: string, utilisateurId: string): Promise<boolean>;
}

export interface GenerateurId {
  nouveau(): string;
}

export interface Horloge {
  maintenant(): Date;
}
