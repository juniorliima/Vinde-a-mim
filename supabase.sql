-- Vinde a Mim: banco de dados das contas, da caminhada salva na nuvem e do painel.
-- Como usar: no Supabase, abra SQL Editor, cole este arquivo inteiro e clique em Run.
-- Pode rodar de novo sem problema: nada é apagado.

-- 1. Perfis (nome da pessoa e quem é administrador)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nome text check (char_length(nome) <= 80),
  is_admin boolean not null default false,
  criado_em timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "perfil: ver o proprio" on public.profiles;
drop policy if exists "perfil: criar o proprio" on public.profiles;
drop policy if exists "perfil: editar o proprio" on public.profiles;
create policy "perfil: ver o proprio" on public.profiles for select to authenticated using (id = auth.uid());
create policy "perfil: criar o proprio" on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "perfil: editar o proprio" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
-- Ninguém consegue se tornar administrador pelo app: só o nome pode ser gravado.
revoke insert, update on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant insert (id, nome) on public.profiles to authenticated;
grant update (nome) on public.profiles to authenticated;

-- 2. Progresso de cada pessoa (candeia, leituras, grifos, pedidos, diário, jejuns...)
create table if not exists public.progresso (
  user_id uuid primary key references auth.users (id) on delete cascade,
  dados jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint progresso_tamanho check (pg_column_size(dados) < 2000000)
);
alter table public.progresso enable row level security;
drop policy if exists "progresso: so o dono" on public.progresso;
create policy "progresso: so o dono" on public.progresso for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.progresso from anon;
grant select, insert, update, delete on public.progresso to authenticated;

-- 3. Eventos anônimos que alimentam o painel (não identificam ninguém)
create table if not exists public.eventos (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('abertura','leu_palavra','capitulo','jornada_dia','jejum_inicio','jejum_fim','pedido','resposta','livro_cap','amostra_fim','compra_clique')),
  dados jsonb check (dados is null or pg_column_size(dados) < 2000),
  dia date not null,
  anon_id text not null check (char_length(anon_id) between 8 and 64),
  plataforma text not null default 'web' check (plataforma in ('web','ios','android')),
  user_id uuid references auth.users (id) on delete set null,
  criado_em timestamptz not null default now(),
  constraint eventos_dia check (dia between date '2026-01-01' and current_date + 1)
);
create index if not exists eventos_dia_idx on public.eventos (dia);
create index if not exists eventos_tipo_dia_idx on public.eventos (tipo, dia);
alter table public.eventos enable row level security;
drop policy if exists "eventos: qualquer um registra" on public.eventos;
create policy "eventos: qualquer um registra" on public.eventos for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());
revoke all on public.eventos from anon, authenticated;
grant insert (tipo, dados, dia, anon_id, plataforma, user_id) on public.eventos to anon, authenticated;

-- 4. Excluir a própria conta (botão "Excluir conta" do app)
create or replace function public.excluir_conta()
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'sem login'; end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.excluir_conta() from public, anon;
grant execute on function public.excluir_conta() to authenticated;

-- 5. Painel (só abre para quem é administrador)
create or replace function public.painel()
returns json language plpgsql stable security definer set search_path = public as $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  r json;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'acesso negado';
  end if;
  select json_build_object(
    'leram_hoje',   (select count(distinct anon_id) from eventos where tipo = 'leu_palavra' and dia = hoje),
    'ativos_hoje',  (select count(distinct anon_id) from eventos where dia = hoje),
    'ativos_7',     (select count(distinct anon_id) from eventos where dia > hoje - 7),
    'ativos_30',    (select count(distinct anon_id) from eventos where dia > hoje - 30),
    'aparelhos',    (select count(distinct anon_id) from eventos),
    'contas',       (select count(*) from profiles),
    'leituras_dia', (select coalesce(json_agg(x order by x.dia), '[]') from (select dia, count(distinct anon_id) n from eventos where tipo = 'leu_palavra' and dia > hoje - 30 group by dia) x),
    'ativos_dia',   (select coalesce(json_agg(x order by x.dia), '[]') from (select dia, count(distinct anon_id) n from eventos where dia > hoje - 30 group by dia) x),
    'jejuns_inicio',(select count(*) from eventos where tipo = 'jejum_inicio' and dia > hoje - 30),
    'jejuns_fim',   (select count(*) from eventos where tipo = 'jejum_fim' and dia > hoje - 30),
    'pedidos',      (select count(*) from eventos where tipo = 'pedido' and dia > hoje - 30),
    'respostas',    (select count(*) from eventos where tipo = 'resposta' and dia > hoje - 30),
    'capitulos',    (select count(*) from eventos where tipo = 'capitulo' and dia > hoje - 30),
    'jornadas',     (select count(*) from eventos where tipo = 'jornada_dia' and dia > hoje - 30),
    'compras',      (select count(*) from eventos where tipo = 'compra_clique' and dia > hoje - 30),
    'livros_total', (select count(*) from eventos where tipo = 'livro_cap' and dia > hoje - 30),
    'livros',       (select coalesce(json_agg(x order by x.n desc), '[]') from (select dados->>'k' k, count(*) n from eventos where tipo = 'livro_cap' and dia > hoje - 30 and dados ? 'k' group by 1) x),
    'plataformas',  (select coalesce(json_agg(x order by x.n desc), '[]') from (select plataforma p, count(distinct anon_id) n from eventos group by 1) x)
  ) into r;
  return r;
end $$;
revoke all on function public.painel() from public, anon;
grant execute on function public.painel() to authenticated;

-- 6. Depois de entrar no app uma vez com o seu e-mail, rode só a linha abaixo
--    (trocando pelo seu e-mail) para liberar o painel para você:
-- update public.profiles set is_admin = true where id = (select id from auth.users where email = 'seuemail@exemplo.com');
