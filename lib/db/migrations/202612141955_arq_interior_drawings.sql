CREATE TABLE public.arq_interior_drawings (
 tenant_id text NOT NULL,
 project_id text NOT NULL REFERENCES public.arch_projetos(id) ON DELETE CASCADE,
 actor_id text NOT NULL,
 revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
 raw text NOT NULL CHECK (octet_length(raw) BETWEEN 1 AND 16000000),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant_id, project_id, actor_id)
);
ALTER TABLE public.arq_interior_drawings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arq_interior_drawings FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.arq_interior_drawings FROM PUBLIC;
CREATE POLICY interior_owner ON public.arq_interior_drawings FOR ALL
 USING (tenant_id = current_setting('app.tenant_id', true)
 AND actor_id = current_setting('app.arq_actor', true))
 WITH CHECK (tenant_id = current_setting('app.tenant_id', true)
 AND actor_id = current_setting('app.arq_actor', true));
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='vendorai_prod') THEN
   GRANT SELECT, INSERT, UPDATE ON public.arq_interior_drawings TO vendorai_prod;
 END IF;
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN
   REVOKE ALL ON public.arq_interior_drawings FROM anon;
 END IF;
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN
   REVOKE ALL ON public.arq_interior_drawings FROM authenticated;
 END IF;
END $$;
