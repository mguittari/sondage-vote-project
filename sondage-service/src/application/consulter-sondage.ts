import type { Sondage } from "../domain/sondage";
import { SondageIntrouvable } from "./erreurs";
import type { SondageRepository } from "./ports";

export { SondageIntrouvable };

export class ConsulterSondage {
  constructor(private readonly sondages: SondageRepository) {}

  async executer(id: string): Promise<Sondage> {
    const sondage = await this.sondages.trouverParId(id);
    if (!sondage) throw new SondageIntrouvable();
    return sondage;
  }
}
