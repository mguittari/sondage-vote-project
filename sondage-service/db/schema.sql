-- Schéma de la base du service métier, exécuté à la création du conteneur PostgreSQL.
-- Après modification : docker compose down -v && docker compose up -d
CREATE TABLE IF NOT EXISTS sondages (
  id             UUID PRIMARY KEY,
  question       VARCHAR(500) NOT NULL,
  mode           VARCHAR(10)  NOT NULL CHECK (mode IN ('unique', 'multiple')),
  debut          TIMESTAMPTZ  NOT NULL,
  fin            TIMESTAMPTZ  NOT NULL,
  association_id VARCHAR(64)  NOT NULL,
  createur_id    VARCHAR(64)  NOT NULL,
  version        INTEGER      NOT NULL DEFAULT 0,
  cloture_le     TIMESTAMPTZ  NULL,  -- clôture anticipée ; NULL tant que le sondage est ouvert
  CHECK (debut < fin)
);

-- Bases créées avant la clôture : ajoute la colonne sans perdre les données
-- (même instruction dans db/migrations/005-cloture-sondage.sql).
ALTER TABLE sondages ADD COLUMN IF NOT EXISTS cloture_le TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS sondages_association_debut_id_idx
  ON sondages (association_id, debut DESC, id DESC);

CREATE TABLE IF NOT EXISTS sondage_options (
  sondage_id UUID         NOT NULL REFERENCES sondages(id) ON DELETE CASCADE,
  rang       INTEGER      NOT NULL,
  libelle    VARCHAR(200) NOT NULL,
  PRIMARY KEY (sondage_id, rang),
  UNIQUE (sondage_id, libelle)
);

CREATE TABLE IF NOT EXISTS votes (
  id         UUID        PRIMARY KEY,
  sondage_id UUID        NOT NULL REFERENCES sondages(id) ON DELETE CASCADE,
  votant_id  VARCHAR(64) NOT NULL,
  le         TIMESTAMPTZ NOT NULL,
  UNIQUE (sondage_id, votant_id)
);

CREATE TABLE IF NOT EXISTS vote_choix (
  vote_id UUID         NOT NULL REFERENCES votes(id) ON DELETE CASCADE,
  rang    INTEGER      NOT NULL,
  libelle VARCHAR(200) NOT NULL,
  PRIMARY KEY (vote_id, rang)
);

CREATE TABLE IF NOT EXISTS evenements_traites (
  evenement_id UUID PRIMARY KEY,
  traite_le TIMESTAMPTZ NOT NULL DEFAULT now()
);
