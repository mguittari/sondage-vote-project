import { ErreurDomaine } from "../domain/erreurs";

export abstract class ErreurApplication extends ErreurDomaine {}

export class SondageIntrouvable extends ErreurApplication {
  readonly code = "sondage-introuvable";
  constructor() { super("Sondage introuvable"); }
}
