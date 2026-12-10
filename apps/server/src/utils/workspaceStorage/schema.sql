-- WeaveTV 工作区文件元数据（Supabase / Postgres）。
-- 文件字节存放在 Storage bucket（默认 weave-tv），这里只存目录结构与版本信息。
create table if not exists public.workspace_files (
  workspace text not null,
  path text not null,
  type text not null check (type in ('file', 'directory')),
  size bigint not null default 0,
  revision text,
  updated_at timestamptz not null default now(),
  primary key (workspace, path)
);

-- list 按 workspace + 路径前缀查询，text_pattern_ops 让 like 'prefix%' 走索引。
create index if not exists workspace_files_prefix_idx
  on public.workspace_files (workspace, path text_pattern_ops);

alter table public.workspace_files enable row level security;
