import { FileSystemAdapter } from 'obsidian';
import type { App, Editor, TFile } from 'obsidian';
import { resolve } from 'node:path';
import { isMarkdownFile } from '../context/obsidian-index';
import { VaultSafetyGuard } from '../t3/vault-guard';
import {
  applySectionEdit,
  contentHash,
  lineDiff,
  type NoteEditProposal,
  type PreparedEditProposal,
} from './proposals';

export interface EditApplyDeps {
  activePath?: string;
  activeEditor?: Editor;
  /** Recheck the review owner after asynchronous reads and immediately before a write. */
  assertCurrent?: () => void;
}

function vaultFile(app: App, path: string): TFile | undefined {
  const file = app.vault.getAbstractFileByPath(path);
  return isMarkdownFile(file) ? file : undefined;
}

async function assertVaultTarget(app: App, path: string): Promise<void> {
  const adapter = app.vault.adapter;
  if (!(adapter instanceof FileSystemAdapter)) {
    throw new Error('无法验证 Vault 路径：当前 Vault 不是本地文件系统。');
  }
  await new VaultSafetyGuard().assertInsideVault(adapter.getBasePath(), resolve(adapter.getBasePath(), path));
}

function revision(file: TFile, content: string): { mtime: number; hash: string } {
  return { mtime: file.stat.mtime, hash: contentHash(content) };
}

function assertActiveEditor(app: App, proposal: PreparedEditProposal, deps: EditApplyDeps): Editor {
  if (deps.activePath !== proposal.path || !deps.activeEditor) {
    throw new Error('请先打开目标笔记，并在原文选区上应用替换。');
  }
  const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit);
  const view = leaf?.view as { file?: TFile; editor?: Editor; getMode?: () => string } | undefined;
  if (view?.file?.path !== proposal.path || view.editor !== deps.activeEditor) {
    throw new Error(`当前编辑器未显示目标笔记：${proposal.path}。`);
  }
  if (view.getMode?.() === 'preview') throw new Error('请切换到编辑模式后再替换选区。');
  return deps.activeEditor;
}

export function wikilinkTarget(path: string): string {
  return path.replace(/\.md$/i, '');
}

function maskInlineMarkdownComments(line: string, state: 'obsidian' | 'html' | undefined): { text: string; state: 'obsidian' | 'html' | undefined } {
  const output = line.split('');
  let mode = state;
  for (let index = 0; index < line.length;) {
    const closing = mode === 'obsidian' ? '%%' : mode === 'html' ? '-->' : undefined;
    if (closing) {
      if (line.startsWith(closing, index)) {
        for (let offset = 0; offset < closing.length; offset += 1) output[index + offset] = ' ';
        index += closing.length;
        mode = undefined;
        continue;
      }
      output[index] = ' ';
      index += 1;
      continue;
    }
    if (line.startsWith('%%', index)) {
      output[index] = ' ';
      output[index + 1] = ' ';
      index += 2;
      mode = 'obsidian';
      continue;
    }
    if (line.startsWith('<!--', index)) {
      for (let offset = 0; offset < 4; offset += 1) output[index + offset] = ' ';
      index += 4;
      mode = 'html';
      continue;
    }
    index += 1;
  }
  return { text: output.join(''), state: mode };
}

function activeMarkdownText(content: string): string {
  const pieces = content.split(/(\r\n|\n|\r)/);
  const hasFrontmatter = /^(?:\uFEFF)?---(?:\r\n|\n|\r)/.test(content);
  let frontmatter = hasFrontmatter;
  let frontmatterOpening = hasFrontmatter;
  let fence: { marker: '`' | '~'; length: number } | undefined;
  let comment: 'obsidian' | 'html' | undefined;
  const output: string[] = [];

  for (const piece of pieces) {
    if (/^\r\n|^\n|^\r$/.test(piece)) {
      output.push(piece);
      continue;
    }
    if (frontmatter) {
      output.push(' '.repeat(piece.length));
      if (frontmatterOpening) {
        frontmatterOpening = false;
        continue;
      }
      if (/^\s*(?:---|\.\.\.)\s*$/.test(piece)) frontmatter = false;
      continue;
    }
    if (fence) {
      output.push(' '.repeat(piece.length));
      const close = new RegExp(`^[ \\t]{0,3}${fence.marker}{${fence.length},}[ \\t]*$`);
      if (close.test(piece)) fence = undefined;
      continue;
    }
    const start = piece.match(/^[ \t]{0,3}(`{3,}|~{3,})/);
    if (start) {
      output.push(' '.repeat(piece.length));
      fence = { marker: start[1][0] as '`' | '~', length: start[1].length };
      continue;
    }
    const masked = maskInlineMarkdownComments(piece, comment);
    output.push(masked.text);
    comment = masked.state;
  }
  return output.join('');
}

function containsActiveWikilink(app: App, content: string, path: string, sourcePath: string): boolean {
  const visible = activeMarkdownText(content).replace(/(`+)[^`\n]*?\1/g, '');
  const target = wikilinkTarget(path);
  const basename = target.slice(target.lastIndexOf('/') + 1).toLowerCase();
  let pendingIndex = false;
  for (const match of visible.matchAll(/(?<!\\)\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)) {
    const link = match[1].trim();
    const resolved = app.metadataCache?.getFirstLinkpathDest?.(link, sourcePath);
    if (resolved) {
      if (resolved.path === path) return true;
      continue;
    }
    const unresolved = wikilinkTarget(link);
    if (unresolved === target) return true;
    if (unresolved.toLowerCase() === basename) pendingIndex = true;
  }
  // A newly created file can be visible in the Vault before link resolution catches up.
  return pendingIndex && Boolean(app.vault.getMarkdownFiles?.().every(file =>
    file.path === path || file.basename.toLowerCase() !== basename));
}

function stableJson(value: Record<string, unknown>): string {
  const clean: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    clean[key] = value[key];
  }
  return JSON.stringify(clean);
}

function frontmatterJson(app: App, file: TFile): string {
  const raw = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
  return stableJson(raw);
}

export async function prepareEditProposal(
  app: App,
  proposal: NoteEditProposal,
  deps: EditApplyDeps = {},
): Promise<PreparedEditProposal> {
  await assertVaultTarget(app, proposal.path);
  const file = vaultFile(app, proposal.path);
  if (!file && proposal.kind !== 'create-note') {
    throw new Error(`未找到笔记：${proposal.path}`);
  }
  let before: string;
  let diffBefore: string | undefined;
  let after = proposal.after;
  let diffAfter = proposal.after;
  let mtime = 0;
  let linkBaseRevision: { mtime: number; hash: string } | undefined;
  let selectionRange: PreparedEditProposal['selectionRange'];
  let baseContent: string | undefined;

  if (proposal.kind === 'create-note') {
    if (file) throw new Error(`笔记已存在，拒绝静默覆盖：${proposal.path}`);
    before = '';
    if (proposal.linkFrom) {
      await assertVaultTarget(app, proposal.linkFrom);
      const source = vaultFile(app, proposal.linkFrom);
      if (!source) throw new Error(`未找到要追加链接的笔记：${proposal.linkFrom}`);
      const content = await app.vault.cachedRead(source);
      if (!containsActiveWikilink(app, content, proposal.path, proposal.linkFrom) && !activeMarkdownText(content + '\n\nx').endsWith('x')) {
        throw new Error('链接将落入未结束的代码块、属性或注释，请先补齐来源笔记。');
      }
      linkBaseRevision = revision(source, content);
    }
  } else if (proposal.kind === 'update-properties') {
    before = frontmatterJson(app, file!);
    const original = JSON.parse(before) as Record<string, unknown>;
    const changed = Object.entries(proposal.properties ?? {})
      .filter(([key, value]) => JSON.stringify(original[key]) !== JSON.stringify(value));
    if (changed.length === 0) throw new Error('Properties 已一致，无需重复写入。');
    diffBefore = JSON.stringify(Object.fromEntries(changed.map(([key]) => [key, original[key]])), null, 2);
    diffAfter = JSON.stringify(Object.fromEntries(changed), null, 2);
    after = JSON.stringify({ ...original, ...(proposal.properties ?? {}) });
    mtime = file!.stat.mtime;
  } else {
    const content = await app.vault.cachedRead(file!);
    baseContent = content;
    mtime = file!.stat.mtime;
    if (proposal.kind === 'replace-selection') {
      const selection = deps.activePath === proposal.path ? deps.activeEditor?.getSelection() : '';
      if (selection && proposal.before && selection.replace(/\r\n?/g, '\n') !== proposal.before.replace(/\r\n?/g, '\n')) {
        throw new Error('当前选区与提案原文不一致，请重新选择原文。');
      }
      before = selection || proposal.before;
      if (!before) throw new Error('replace-selection 需要当前选区或提案中的 before 内容。');
      if (deps.activePath === proposal.path && deps.activeEditor) {
        const from = deps.activeEditor.getCursor('from');
        const to = deps.activeEditor.getCursor('to');
        selectionRange = [from.line, from.ch, to.line, to.ch, contentHash(deps.activeEditor.getValue())];
      }
    } else {
      before = content;
      // Keep `after` as the section body. `applyPreparedEdit` re-applies it to the
      // current file content after the revision check, so storing the whole note
      // here would append a second copy of the note.
      diffAfter = applySectionEdit(content, proposal);
    }
  }

  return {
    ...proposal,
    before,
    after,
    ...(linkBaseRevision ? { linkBaseRevision } : {}),
    baseRevision: file
      ? revision(file, baseContent ?? await app.vault.cachedRead(file))
      : { mtime, hash: contentHash('') },
    diff: lineDiff(diffBefore ?? before, diffAfter),
    targetExists: Boolean(file),
    ...(selectionRange ? { selectionRange } : {}),
  };
}

export async function applyPreparedEdit(
  app: App,
  proposal: PreparedEditProposal,
  deps: EditApplyDeps = {},
): Promise<void> {
  deps.assertCurrent?.();
  await assertVaultTarget(app, proposal.path);
  const file = vaultFile(app, proposal.path);
  if (proposal.kind !== 'create-note') {
    if (!file) throw new Error(`编辑目标已不存在：${proposal.path}`);
  } else if (file) {
    throw new Error(`笔记已存在，已中止创建：${proposal.path}`);
  }
  let linkSource: TFile | undefined;
  if (proposal.kind === 'create-note' && proposal.linkFrom && proposal.linkBaseRevision) {
    await assertVaultTarget(app, proposal.linkFrom);
    const source = vaultFile(app, proposal.linkFrom);
    if (!source) throw new Error(`要追加链接的笔记已不存在：${proposal.linkFrom}`);
    const current = await app.vault.cachedRead(source);
    if (contentHash(current) !== proposal.linkBaseRevision.hash) {
      throw new Error(`「${proposal.linkFrom}」已被外部修改，已中止创建与链接写入。请重新生成编辑提案。`);
    }
    linkSource = source;
  }

  switch (proposal.kind) {
    case 'replace-selection': {
      const editor = assertActiveEditor(app, proposal, deps);
      const diskContent = await app.vault.read(file!);
      if (contentHash(diskContent) !== proposal.baseRevision.hash) {
        throw new Error(`「${proposal.path}」已被外部修改，已中止写入。请重新生成编辑提案。`);
      }
      assertActiveEditor(app, proposal, deps);
      const editorValue = editor.getValue();
      if (proposal.selectionRange && contentHash(editorValue) !== proposal.selectionRange[4]) {
        throw new Error('编辑器内容已被外部修改，已中止写入。请重新生成编辑提案。');
      }
      const currentFrom = editor.getCursor('from');
      const currentTo = editor.getCursor('to');
      if (proposal.selectionRange
        && (currentFrom.line !== proposal.selectionRange[0]
          || currentFrom.ch !== proposal.selectionRange[1]
          || currentTo.line !== proposal.selectionRange[2]
          || currentTo.ch !== proposal.selectionRange[3])) {
        throw new Error('当前选区位置已变化，已中止写入。请重新生成编辑提案。');
      }
      const selected = editor.getSelection();
      if (selected !== proposal.before) {
        throw new Error('当前选区已变化，已中止写入。请重新生成编辑提案。');
      }
      const newline = editorValue.includes('\r\n') ? '\r\n' : editorValue.includes('\r') ? '\r' : '\n';
      deps.assertCurrent?.();
      editor.replaceRange(proposal.after.replace(/\r\n|\n|\r/g, newline), currentFrom, currentTo);
      return;
    }
    case 'insert-section':
    case 'complete-section':
      await app.vault.process(file!, content => {
        deps.assertCurrent?.();
        if (file!.path !== proposal.path || contentHash(content) !== proposal.baseRevision.hash) {
          throw new Error(`「${proposal.path}」已被外部修改，已中止写入。请重新生成编辑提案。`);
        }
        return applySectionEdit(content, proposal);
      });
      return;
    case 'update-properties':
      await app.fileManager.processFrontMatter(file!, rawFrontmatter => {
        deps.assertCurrent?.();
        const frontmatter = rawFrontmatter as Record<string, unknown>;
        if (file!.path !== proposal.path || stableJson(frontmatter) !== proposal.before) {
          throw new Error(`「${proposal.path}」的 Properties 已被外部修改，已中止写入。请重新生成编辑提案。`);
        }
        for (const [key, value] of Object.entries(proposal.properties ?? {})) {
          frontmatter[key] = value;
        }
      });
      return;
    case 'create-note': {
      const parent = proposal.path.split('/').slice(0, -1).join('/');
      if (parent) await ensureVaultFolder(app, parent, deps);
      deps.assertCurrent?.();
      const created = await app.vault.create(proposal.path, proposal.after);
      if (linkSource) {
        const link = `[[${wikilinkTarget(proposal.path)}]]`;
        try {
          await app.vault.process(linkSource, content => {
            if (linkSource.path !== proposal.linkFrom || contentHash(content) !== proposal.linkBaseRevision!.hash) {
              throw new Error(`「${proposal.linkFrom}」已被外部修改，已中止创建与链接写入。请重新生成编辑提案。`);
            }
            const newline = content.includes('\r\n') ? '\r\n' : content.includes('\r') ? '\r' : '\n';
            if (containsActiveWikilink(app, content, proposal.path, proposal.linkFrom)) return content;
            const suffix = content.match(/(?:\r\n|\n|\r)+$/)?.[0] ?? '';
            const trimmed = content.slice(0, content.length - suffix.length);
            const separator = trimmed ? `${newline}${newline}` : '';
            return `${trimmed}${separator}${link}${suffix}`;
          });
        } catch {
          const current = app.vault.getAbstractFileByPath(proposal.path);
          let canTrash = current === created;
          if (canTrash) {
            try {
              canTrash = (await app.vault.read(created)) === proposal.after;
            } catch {
              canTrash = false;
            }
          }
          if (!canTrash) {
            throw new Error(`向「${proposal.linkFrom}」追加 wikilink 失败，已保留「${proposal.path}」中的并发修改。`);
          }
          try {
            await app.fileManager.trashFile(created);
          } catch {
            throw new Error(`笔记「${proposal.path}」已创建，但向「${proposal.linkFrom}」追加 wikilink 失败，且回滚新笔记失败；请手动检查。`);
          }
          throw new Error(`向「${proposal.linkFrom}」追加 wikilink 失败，已回滚新笔记「${proposal.path}」。`);
        }
      }
      return;
    }
    default:
      throw new Error('不支持的编辑类型。');
  }
}

async function ensureVaultFolder(app: App, path: string, deps: EditApplyDeps): Promise<void> {
  const segments = path.split('/').filter(Boolean);
  let current = '';
  for (const segment of segments) {
    current = current ? `${current}/${segment}` : segment;
    const existing = app.vault.getAbstractFileByPath(current);
    if (existing) {
      if (!('children' in existing)) {
        throw new Error(`无法创建父目录，路径已被文件占用：${current}`);
      }
      continue;
    }
    deps.assertCurrent?.();
    try {
      await app.vault.createFolder(current);
    } catch (error) {
      const after = app.vault.getAbstractFileByPath(current);
      if (!after || !('children' in after)) throw error;
    }
  }
}
