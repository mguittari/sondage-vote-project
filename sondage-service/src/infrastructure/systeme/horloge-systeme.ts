import type { Horloge } from "../../application/ports";

export class HorlogeSysteme implements Horloge {
  maintenant(): Date {
    return new Date();
  }
}
