// Sincroniza os arquivos copiados verbatim do Foglamp (primitivos de
// packages/ui, o hook use-mobile e o fork do evilcharts) com a cópia local.
//
// uso: bun scripts/sync-upstream.ts [--apply] [--src <pasta do clone do foglamp>]
//
// Sem --apply só imprime o que mudaria. A pasta do clone vem de --src, da
// variável FOGLAMP_DIR ou de /tmp/foglamp (faça `git clone --depth 1
// https://github.com/foglamp-labs/foglamp /tmp/foglamp`).
//
// Para cada arquivo: reescreve os imports para @/registry/base-vega/*,
// aplica os patches fixos abaixo (correções registradas no mapa do design
// system, §21.13) e carimba o cabeçalho de atribuição exigido pela Apache-2.0
// §4(b). O resultado e a lista de origem ficam em scripts/upstream-map.json.

import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const srcFlag = args.indexOf("--src");
const SRC =
  srcFlag >= 0
    ? path.resolve(args[srcFlag + 1] ?? "")
    : (process.env.FOGLAMP_DIR ?? "/tmp/foglamp");

if (!existsSync(path.join(SRC, "packages/ui/src/components"))) {
  console.error(`clone do Foglamp não encontrado em ${SRC}`);
  process.exit(1);
}

const commit = Bun.spawnSync(["git", "-C", SRC, "rev-parse", "--short", "HEAD"])
  .stdout.toString()
  .trim();

type Patch = { find: string; replace: string; note: string };

type Source = {
  // pasta de origem relativa ao clone
  from: string;
  // pasta de destino relativa à raiz do repo
  to: string;
  // extensões aceitas
  ext: string[];
  // reescritas de import aplicadas a todo arquivo da fonte
  rewrites: [RegExp, string][];
  // patches por nome de arquivo (basename)
  patches: Record<string, Patch[]>;
  // cabeçalho por arquivo
  header: (upstreamPath: string, notes: string[]) => string;
};

const uiRewrites: [RegExp, string][] = [
  [/@foglamp\/ui\/components\//g, "@/registry/base-vega/ui/"],
  [/@foglamp\/ui\/lib\//g, "@/registry/base-vega/lib/"],
  [/@foglamp\/ui\/hooks\//g, "@/registry/base-vega/hooks/"],
];

const apacheHeader = (upstreamPath: string, notes: string[]) =>
  [
    `// Derivado do Foglamp (https://github.com/foglamp-labs/foglamp, ${upstreamPath} @ ${commit}), Apache-2.0.`,
    `// Modificado por joaodadas/lume: ${["imports reescritos para @/registry/base-vega/*", ...notes].join("; ")}.`,
    "",
  ].join("\n");

// Sem group-has-*. O Tailwind gera `:where(.group):has(...) *`, um :has fora
// do sujeito. O Chromium passa a recalcular o estilo de muita coisa a cada
// mudança do DOM dentro de um grupo, e cada medida de layout da página (um
// getBoundingClientRect, um gráfico que mede rótulo) fica cara. Cada troca
// abaixo mantém o resultado: irmão anterior (`~`) quando a ordem do DOM
// garante, e variável CSS posta por um :has no próprio grupo (sujeito,
// barato) quando não garante.
const GROUP_HAS: Record<string, Patch[]> = {
  "avatar.tsx": [
    {
      find: '"group/avatar-group flex -space-x-2 *:data-[slot=avatar]:ring-2 *:data-[slot=avatar]:ring-background",',
      replace:
        '"group/avatar-group flex -space-x-2 *:data-[slot=avatar]:ring-2 *:data-[slot=avatar]:ring-background",\n\t\t\t\t"has-data-[size=lg]:[--avatar-group-count-size:calc(var(--spacing)*10)] has-data-[size=lg]:[--avatar-group-count-icon:calc(var(--spacing)*5)] has-data-[size=sm]:[--avatar-group-count-size:calc(var(--spacing)*6)] has-data-[size=sm]:[--avatar-group-count-icon:calc(var(--spacing)*3)]",',
      note: "o AvatarGroup passa o tamanho da contagem por variável",
    },
    {
      find: "size-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm text-muted-foreground ring-2 ring-background group-has-data-[size=lg]/avatar-group:size-10 group-has-data-[size=sm]/avatar-group:size-6 [&>svg]:size-4 group-has-data-[size=lg]/avatar-group:[&>svg]:size-5 group-has-data-[size=sm]/avatar-group:[&>svg]:size-3",
      replace:
        "size-[var(--avatar-group-count-size,calc(var(--spacing)*8))] shrink-0 items-center justify-center rounded-full bg-muted text-sm text-muted-foreground ring-2 ring-background [&>svg]:size-[var(--avatar-group-count-icon,calc(var(--spacing)*4))]",
      note: "o AvatarGroupCount lê o tamanho da variável, sem group-has",
    },
  ],
  "command.tsx": [
    {
      find: "group-has-data-[slot=command-shortcut]/command-item:hidden",
      replace: "[[data-slot=command-shortcut]~&]:hidden",
      note: "o check do CommandItem some pelo atalho irmão, sem group-has",
    },
  ],
  "combobox.tsx": [
    {
      find: '\t\t\t<InputGroupAddon align="inline-end">\n\t\t\t\t{showTrigger && (',
      replace:
        '\t\t\t<InputGroupAddon align="inline-end">\n\t\t\t\t{/* O limpar vem antes do gatilho no DOM: o gatilho some pelo irmão anterior, e os dois nunca aparecem juntos. */}\n\t\t\t\t{showClear && <ComboboxClear disabled={disabled} />}\n\t\t\t\t{showTrigger && (',
      note: "o ComboboxClear vem antes do gatilho no DOM",
    },
    {
      find: "\t\t\t\t)}\n\t\t\t\t{showClear && <ComboboxClear disabled={disabled} />}\n\t\t\t</InputGroupAddon>",
      replace: "\t\t\t\t)}\n\t\t\t</InputGroupAddon>",
      note: "idem",
    },
    {
      find: "group-has-data-[slot=combobox-clear]/input-group:hidden",
      replace: "[[data-slot=combobox-clear]~&]:hidden",
      note: "o gatilho some pelo limpar irmão, sem group-has",
    },
  ],
  "alert.tsx": [
    {
      find: "group-has-[>svg]/alert:col-start-2",
      replace: "[svg~&]:col-start-2",
      note: "o AlertTitle vai para a coluna 2 pelo ícone irmão, sem group-has",
    },
  ],
  "alert-dialog.tsx": [
    {
      find: "group-has-data-[slot=alert-dialog-media]/alert-dialog-content:col-start-2",
      replace: "[[data-slot=alert-dialog-media]~&]:col-start-2",
      note: "o AlertDialogTitle vai para a coluna 2 pela mídia irmã, sem group-has",
    },
  ],
  "field.tsx": [
    {
      find: '"group/field flex w-full gap-3 data-[invalid=true]:text-destructive",',
      replace:
        '"group/field flex w-full gap-3 data-[invalid=true]:text-destructive has-data-horizontal:[--field-description-wrap:balance] has-disabled:[--field-control-opacity:50%]",',
      note: "o Field passa por variável o text-balance da descrição e o esmaecido do Checkbox",
    },
    {
      find: "group-has-data-horizontal/field:text-balance",
      replace: "[text-wrap:var(--field-description-wrap)]",
      note: "o FieldDescription lê o text-wrap da variável, sem group-has",
    },
  ],
  "checkbox.tsx": [
    {
      find: "group-has-disabled/field:opacity-50",
      replace: "opacity-[var(--field-control-opacity,1)]",
      note: "o Checkbox lê o esmaecido do Field por variável, sem group-has",
    },
  ],
  "input-group.tsx": [
    {
      find: " group-has-[>input]/input-group:pt-2",
      replace: "",
      note: "group-has sem efeito removido do addon block-start (o pt-2 já está na base)",
    },
    {
      find: " group-has-[>input]/input-group:pb-2",
      replace: "",
      note: "idem no block-end",
    },
  ],
  "item.tsx": [
    {
      find: '"group/item flex w-full flex-wrap items-center rounded-md text-sm transition-colors duration-100 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [a]:transition-colors [a]:hover:bg-muted",',
      replace:
        '"group/item flex w-full flex-wrap items-center rounded-md text-sm transition-colors duration-100 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [a]:transition-colors [a]:hover:bg-muted has-data-[slot=item-description]:[--item-media-self:flex-start] has-data-[slot=item-description]:[--item-media-translate:0_calc(var(--spacing)*0.5)]",',
      note: "o Item com descrição passa o alinhamento da mídia por variável",
    },
    {
      find: "group-has-data-[slot=item-description]/item:translate-y-0.5 group-has-data-[slot=item-description]/item:self-start",
      replace:
        "[align-self:var(--item-media-self)] [translate:var(--item-media-translate)]",
      note: "o ItemMedia lê o alinhamento da variável, sem group-has",
    },
  ],
};

const SOURCES: Source[] = [
  {
    from: "packages/ui/src/components",
    to: "registry/base-vega/ui",
    ext: [".tsx"],
    rewrites: uiRewrites,
    header: apacheHeader,
    patches: {
      "sidebar.tsx": [
        {
          find: "hsl(var(--sidebar-border))",
          replace: "var(--sidebar-border)",
          note: "hsl() removido do variant outline (os tokens são oklch, hsl(var()) é CSS inválido)",
        },
        {
          find: "hsl(var(--sidebar-accent))",
          replace: "var(--sidebar-accent)",
          note: "idem para --sidebar-accent",
        },
        // Sem group-has (ver GROUP_HAS abaixo): o li diz por variável se tem
        // o ⋯, e o botão lê a variável.
        {
          find: 'cn("group/menu-item relative", className)',
          replace:
            'cn(\n\t\t\t\t"group/menu-item relative has-data-[sidebar=menu-action]:[--sidebar-menu-button-pr:calc(var(--spacing)*8)]",\n\t\t\t\tclassName,\n\t\t\t)',
          note: "o SidebarMenuItem com ⋯ passa o recuo do botão por variável",
        },
        {
          find: "group-has-data-[sidebar=menu-action]/menu-item:pr-8",
          replace: "pr-[var(--sidebar-menu-button-pr,calc(var(--spacing)*2))]",
          note: "o SidebarMenuButton lê o recuo da variável, sem group-has",
        },
      ],
      "table.tsx": [
        {
          find: "border-t dark:border-[#1E1E1E] border-[#EBEBEB]",
          replace: "border-t border-border/50 dark:border-border/40",
          note: "hex do footer trocado pelos tokens de borda",
        },
        {
          find: "border-t dark:border-[#2A2A2A] border-[#EBEBEB]",
          replace: "border-t border-border/50 dark:border-border/40",
          note: "hex da caption trocado pelos tokens de borda",
        },
        {
          find: '        // "border-l border-[#EBEBEB] first:border-l-0 dark:border-[#1E1E1E]",\n',
          replace: "",
          note: "comentário com hex removido",
        },
      ],
      ...GROUP_HAS,
    },
  },
  {
    from: "packages/ui/src/hooks",
    to: "registry/base-vega/hooks",
    ext: [".ts"],
    rewrites: uiRewrites,
    header: apacheHeader,
    patches: {},
  },
  {
    from: "apps/web/src/components/evilcharts",
    to: "registry/base-vega/components/evilcharts",
    ext: [".tsx", ".ts"],
    rewrites: [
      [
        /@\/components\/evilcharts\/ui\//g,
        "@/registry/base-vega/components/evilcharts/core/",
      ],
      [
        /@\/components\/evilcharts\//g,
        "@/registry/base-vega/components/evilcharts/",
      ],
      [/@\/lib\/utils/g, "@/registry/base-vega/lib/utils"],
      [/@foglamp\/ui\/lib\/utils/g, "@/registry/base-vega/lib/utils"],
      [/@foglamp\/ui\/components\//g, "@/registry/base-vega/ui/"],
    ],
    header: (upstreamPath, notes) =>
      [
        "// Evil Charts (https://evilcharts.com), MIT, (c) 2026 Gurbinder.",
        `// Vendorizado via Foglamp (https://github.com/foglamp-labs/foglamp, ${upstreamPath} @ ${commit}, Apache-2.0).`,
        `// Modificado por joaodadas/lume: ${["imports reescritos para @/registry/base-vega/*", ...notes].join("; ")}.`,
        "",
      ].join("\n"),
    patches: {},
  },
];

type MapEntry = { upstream: string; patches: string[] };
const map: { commit: string; files: Record<string, MapEntry> } = {
  commit,
  files: {},
};
let changed = 0;
let created = 0;
let same = 0;

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

// Arquivos que o lume reescreveu por inteiro: o sync registra a origem no
// mapa, mas não sobrescreve. Mudança upstream nesses arquivos é revisada à mão.
const REESCRITOS: Record<string, string> = {
  "registry/base-vega/ui/drawer.tsx":
    "reescrito sobre @base-ui/react/dialog no lugar do vaul (v0.2.0); o sync não sobrescreve",
};

function applyPatches(content: string, patches: Patch[], file: string) {
  let out = content;
  const notes: string[] = [];
  for (const p of patches) {
    if (!out.includes(p.find)) {
      console.error(`patch não encontrado em ${file}: ${p.find}`);
      process.exit(1);
    }
    out = out.split(p.find).join(p.replace);
    notes.push(p.note);
  }
  return { out, notes };
}

for (const source of SOURCES) {
  const fromDir = path.join(SRC, source.from);
  const files = (await walk(fromDir)).filter((f) =>
    source.ext.includes(path.extname(f)),
  );
  for (const abs of files) {
    const rel = path.relative(fromDir, abs);
    const upstreamPath = path.posix.join(
      source.from,
      rel.split(path.sep).join("/"),
    );
    // A pasta ui/ do evilcharts vira core/: a CLI do shadcn reescreve qualquer
    // import com /ui/<item> para o alias ui do consumidor, e tooltip colide.
    const relDest = rel.replace(/^ui(\/|$)/, "core$1");
    const dest = path.join(ROOT, source.to, relDest);
    const destRel = path.relative(ROOT, dest).split(path.sep).join("/");
    const reescrito = REESCRITOS[destRel];
    if (reescrito) {
      map.files[destRel] = { upstream: upstreamPath, patches: [reescrito] };
      same++;
      continue;
    }
    let content = await readFile(abs, "utf8");
    for (const [re, to] of source.rewrites) content = content.replace(re, to);
    const { out, notes } = applyPatches(
      content,
      source.patches[path.basename(rel)] ?? [],
      rel,
    );
    const final = source.header(upstreamPath, notes) + out;
    map.files[destRel] = { upstream: upstreamPath, patches: notes };
    const existing = existsSync(dest) ? await readFile(dest, "utf8") : null;
    if (existing === final) {
      same++;
      continue;
    }
    if (existing === null) created++;
    else changed++;
    console.log(`${existing === null ? "novo    " : "mudou   "} ${destRel}`);
    if (apply) {
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, final);
    }
  }
}

if (apply) {
  await mkdir(path.join(ROOT, "scripts"), { recursive: true });
  await writeFile(
    path.join(ROOT, "scripts/upstream-map.json"),
    `${JSON.stringify(map, null, 2)}\n`,
  );
}

console.log(
  `${apply ? "aplicado" : "simulação"}: ${created} novos, ${changed} alterados, ${same} iguais (foglamp @ ${commit})`,
);
