import type { SondageRepository } from "./ports";
import { SondageIntrouvable } from "./erreurs";

export interface ResultatsSondage {
  sondageId: string;
  nombreVotes: number;
  options: { option: string; nombreChoix: number }[];
}

export class ConsulterResultatsSondage {
  constructor(private readonly sondages: Pick<SondageRepository, "trouverParId">) {}

  async executer(sondageId: string): Promise<ResultatsSondage> {
    const sondage = await this.sondages.trouverParId(sondageId);
    if (!sondage) throw new SondageIntrouvable();

    return {
      sondageId: sondage.id,
      nombreVotes: sondage.votes.length,
      options: sondage.options.map(option => ({
        option,
        nombreChoix: sondage.votes.filter(vote => vote.options.includes(option)).length,
      })),
    };
  }
}
