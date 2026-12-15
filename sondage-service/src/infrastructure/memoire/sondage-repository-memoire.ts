import type { PositionCurseurSondage, SondageRepository } from "../../application/ports";
import { PeriodeSondage } from "../../domain/PeriodeSondage";
import { Sondage } from "../../domain/sondage";

export class SondageRepositoryMemoire implements SondageRepository {
  private readonly sondages = new Map<string, Sondage>();

  async trouverParId(id: string): Promise<Sondage | null> {
    const sondage = this.sondages.get(id);
    return sondage ? copier(sondage) : null;
  }

  async listerParAssociation(associationId: string, après: PositionCurseurSondage | undefined, limite: number): Promise<Sondage[]> {
    return [...this.sondages.values()]
      .filter(sondage => sondage.associationId === associationId)
      .sort((a, b) => {
        const différenceDate = b.periode.dateDebut.getTime() - a.periode.dateDebut.getTime();
        if (différenceDate !== 0) return différenceDate;
        return a.id > b.id ? -1 : a.id < b.id ? 1 : 0;
      })
      .filter(sondage => après === undefined ||
        sondage.periode.dateDebut.getTime() < après.debut.getTime() ||
        (sondage.periode.dateDebut.getTime() === après.debut.getTime() && sondage.id < après.id))
      .slice(0, limite)
      .map(copier);
  }

  async enregistrer(sondage: Sondage): Promise<void> {
    this.sondages.set(sondage.id, copier(sondage));
  }
}

function copier(sondage: Sondage): Sondage {
  return Sondage.restaurer(sondage.id, {
    question: sondage.question,
    options: [...sondage.options],
    mode: sondage.mode,
    periode: new PeriodeSondage(
      sondage.periode.dateDebut,
      sondage.periode.dateFin,
    ),
    associationId: sondage.associationId,
    createurId: sondage.createurId,
    clotureLe: sondage.clotureLe,
    votes: sondage.votes.map(vote => ({
      id: vote.id,
      votantId: vote.votantId,
      options: [...vote.options],
      le: new Date(vote.le.getTime()),
    })),
  });
}
