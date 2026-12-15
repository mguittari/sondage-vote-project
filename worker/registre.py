import psycopg


class RegistreEvenementsPostgres:
    def __init__(self, database_url: str):
        self.database_url = database_url

    def preparer(self) -> None:
        # Le schéma d'initialisation ne s'exécute pas de nouveau sur un volume existant.
        with psycopg.connect(self.database_url) as connexion:
            connexion.execute("""
                CREATE TABLE IF NOT EXISTS evenements_traites (
                    evenement_id UUID PRIMARY KEY,
                    traite_le TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """)

    def est_traite(self, evenement_id: str) -> bool:
        with psycopg.connect(self.database_url) as connexion:
            return connexion.execute(
                "SELECT 1 FROM evenements_traites WHERE evenement_id = %s",
                (evenement_id,),
            ).fetchone() is not None

    def marquer_traite(self, evenement_id: str) -> None:
        with psycopg.connect(self.database_url) as connexion:
            connexion.execute(
                "INSERT INTO evenements_traites (evenement_id) VALUES (%s) ON CONFLICT DO NOTHING",
                (evenement_id,),
            )
