import { ErreurDomaine } from "../domain/erreurs";

export abstract class ErreurApplication extends ErreurDomaine {}

export class SondageIntrouvable extends ErreurApplication {
  readonly code = "sondage-introuvable";
  constructor() { super("Sondage introuvable"); }
}

export class ConflitDEcriture extends ErreurApplication {
  readonly code = "conflit-ecriture";
  constructor() { super("Le sondage a été modifié entre-temps"); }
}
