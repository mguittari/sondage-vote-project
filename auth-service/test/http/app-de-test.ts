import { Connecter, Deconnecter, DelivreurJetons, Inscrire, Rafraichir } from "../../src/application/cas-usage";
import { HacheurArgon2 } from "../../src/infrastructure/crypto/argon2";
import { FabriqueJetonOpaqueSha256 } from "../../src/infrastructure/crypto/jeton-opaque";
import { EmetteurJwtRs256 } from "../../src/infrastructure/crypto/jwt";
import { construireApp } from "../../src/infrastructure/http/app";
import { LimiteurDebitMemoire } from "../../src/infrastructure/memoire/limiteur-debit-memoire";
import { RefreshTokenRepositoryMemoire, UtilisateurRepositoryMemoire } from "../../src/infrastructure/memoire/repositories-memoire";
import { GenerateurUuid, HorlogeSysteme, RolesParConfiguration } from "../../src/infrastructure/systeme/systeme";

// Même assemblage que main.ts, avec des repositories en mémoire.
export async function appDeTest(limiteur = new LimiteurDebitMemoire(5, 60_000)) {
  const utilisateurs = new UtilisateurRepositoryMemoire();
  const hacheur = new HacheurArgon2();
  const refresh = new RefreshTokenRepositoryMemoire();
  const ids = new GenerateurUuid();
  const horloge = new HorlogeSysteme();
  const opaques = new FabriqueJetonOpaqueSha256();
  const emetteur = await EmetteurJwtRs256.generer({ emetteur: "auth-service", audience: "sondage-service" });
  const jetons = new DelivreurJetons(emetteur, opaques, refresh, ids);
  return construireApp(
    {
      inscrire: new Inscrire(utilisateurs, hacheur, ids, new RolesParConfiguration()),
      connecter: new Connecter(utilisateurs, hacheur, jetons, ids, horloge),
      rafraichir: new Rafraichir(utilisateurs, opaques, refresh, jetons, horloge),
      deconnecter: new Deconnecter(opaques, refresh, horloge),
    },
    () => emetteur.jwks(),
    limiteur,
  );
}
