import type { ContextMode } from '../context/context-pack';

export interface KnowledgeWorkSkill {
  id: string;
  name: string;
  displayName: string;
  description: string;
  contextMode: ContextMode;
  prompt: string;
  inputs: string[];
  tools: string[];
  output: string;
}

export const KNOWLEDGE_WORK_SKILLS: readonly KnowledgeWorkSkill[] = [
  {
    id: 'literature-review',
    name: 'literature-review',
    displayName: '文献综述',
    description: '比较一组论文笔记的方法、证据与缺口。引用必须来自真实笔记。',
    contextMode: 'related',
    inputs: ['论文笔记', '研究问题'],
    tools: ['search_notes', 'get_note_metadata', 'get_section', 'get_backlinks'],
    output: '文献矩阵与对比草稿（需 Diff 审批后写入）',
    prompt: [
      '请以 /literature-review 工作流处理当前 Context Pack。',
      '输出：研究问题、论文矩阵（方法/证据/限制）、共同缺口、可验证的下一步。',
      '每个引用必须使用 Context Pack 中真实存在的笔记路径或 wikilink；证据不足时明确写“上下文不足”，不要编造论文、结论或链接。',
      '当前版本未接入 Obsidian 原生工具；不要声称调用 search_notes、get_backlinks 等工具，只使用本轮 Context Pack。',
      '只生成草稿，不要直接修改 Vault。',
    ].join('\n'),
  },
  {
    id: 'project-resume',
    name: 'project-resume',
    displayName: '项目续接',
    description: '从项目入口和最近会话恢复目标、决策、未完成事项与下一步。',
    contextMode: 'active',
    inputs: ['项目入口笔记', '最近会话/产出'],
    tools: ['get_note_metadata', 'get_section'],
    output: '当前状态/决策/未完成/下一步摘要',
    prompt: [
      '请以 /project-resume 工作流处理当前 Context Pack。',
      '读取项目入口中的目标、状态、关键决策、实验和未解决问题。',
      '输出当前状态、已确认决策、未完成事项、下一步和仍需用户确认的问题。',
      '区分“笔记中的历史记录”和“当前事实”，标注来源与时间；不要假设旧决策仍然有效。',
      '当前版本未接入 Obsidian 原生工具；不要声称调用未提供的工具。',
    ].join('\n'),
  },
  {
    id: 'knowledge-audit',
    name: 'knowledge-audit',
    displayName: '知识审计',
    description: '发现重复、断链、缺链接、过时结论和结构问题，只输出报告。',
    contextMode: 'related',
    inputs: ['笔记范围/项目/标签'],
    tools: ['search_notes', 'get_backlinks', 'get_note_metadata'],
    output: '仅建议报告，不修改文件',
    prompt: [
      '请以 /knowledge-audit 工作流审计当前 Context Pack 及可解释的 1 跳关系。',
      '输出重复、断链、缺失链接、过时结论、孤立笔记和结构问题的候选列表。',
      '每个问题必须带路径和证据；没有证据的推断标记为“待确认”。',
      '当前版本未接入 Obsidian 原生工具；不要声称调用 search_notes、get_backlinks 等工具，只审计 Context Pack 与已注入的关系数据。',
      '只输出报告，不修改任何文件，也不要编造不存在的笔记。',
    ].join('\n'),
  },
];

export function knowledgeSkill(id: string): KnowledgeWorkSkill | undefined {
  return KNOWLEDGE_WORK_SKILLS.find(skill => skill.id === id);
}
