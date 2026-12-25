#!/usr/bin/env node
// Read-only structural checks for spec-and-sprints roadmaps. No dependencies.
//
//   node validate-roadmap.mjs <roadmap.md> [--repo <root>] [--next] [--against <rev>] [--json]
//
// --repo     also checks that paths in "Files affected" exist unless marked (new)
// --next     prints the executable tasks (prerequisites done, no blocker) in sprint order
// --against  compares with the committed version at <rev> (git): a requirement or task ID
//            that disappeared, or an evidence line that changed, is an error
// --json     machine-readable output
//
// It checks structure only. It cannot judge design, test adequacy, or truthfulness.
//
// Syntax it enforces:
// - Header: exactly one `Status:` (DRAFT, READY, IN_PROGRESS, BLOCKED, COMPLETE);
//   `Last updated: YYYY-MM-DD`; `Baseline:` (warning when missing).
// - Sections: `## How to use this document`, `## Change log`, `## Resume`, and
//   `## Todo checklist`, which must be last.
// - Requirements: `- FR-001 [required]: text` or `[deferred]`, unique IDs. Every required
//   item has an active task or a `Forecast coverage:` allocation.
// - Tasks: `#### S1-T01: Title` (legacy `T001` accepted) under `## Sprint N: Title`, with
//   the fields in REQUIRED_FIELDS. Optional: Runtime, Blocker, Disposition. No Progress,
//   State, or Status field in a task.
// - Files affected rows: `- path[:symbol] - note`; `(new)` marks a proposed file.
// - Evidence: `none`, or `YYYY-MM-DD | what ran | pass|fail|partial | revision` lines. A
//   checked task needs at least one `pass` line.
// - Checklist: `### Sprint N: Title` groups with rows `- [ ] ID: Title [state]`, one row
//   per task, with the same title and sprint as its task block. `[x]` means done; other
//   states are ready, in_progress, blocked (needs Blocker), deferred and superseded (need
//   Disposition).
// - Resume: `Next task:` is a known task ID or `none`.
// - Change log: at least one `- YYYY-MM-DD | who | what` line.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const TASK_ID = /^(?:T\d{3,}|S\d+-T\d{2,})$/;
const REQ_ID = /^(?:FR|NFR)-\d{3,}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EVIDENCE_LINE = /^(\d{4}-\d{2}-\d{2}) \| .+? \| (pass|fail|partial) \| .+$/;
const DOC_STATES = ['DRAFT', 'READY', 'IN_PROGRESS', 'BLOCKED', 'COMPLETE'];
const INACTIVE = new Set(['deferred', 'superseded']);
const STATES = new Set(['planned', 'ready', 'in_progress', 'blocked', 'done', ...INACTIVE]);
const REQUIRED_FIELDS = ['Requirements', 'Depends on', 'Description', 'Acceptance criteria',
  'Files affected', 'Validation', 'Test rationale', 'Evidence'];
const OPTIONAL_FIELDS = ['Runtime', 'Blocker', 'Disposition'];
const STATUS_FIELDS = ['Progress', 'State', 'Status'];
const FIELD_PATTERN = new RegExp(`^(${[...REQUIRED_FIELDS, ...OPTIONAL_FIELDS, ...STATUS_FIELDS].join('|')}):\\s*(.*)$`);
const REQUIRED_SECTIONS = ['## How to use this document', '## Change log', '## Resume', '## Todo checklist'];

function plainLines(source) {
  let fence = null;
  return source.replace(/^﻿/, '').split(/\r?\n/).map((line) => {
    const marker = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length &&
          line.slice(line.indexOf(marker[1]) + marker[1].length).trim() === '') fence = null;
      return '';
    }
    if (marker) { fence = marker[1]; return ''; }
    return line;
  });
}

const sprintNumber = (sprint) => Number(sprint?.match(/^Sprint (\d+):/)?.[1] ?? NaN);

export function validateRoadmap(source, options = {}) {
  const lines = plainLines(source);
  const errors = [];
  const warnings = [];
  const error = (line, message) => errors.push(`Line ${line}: ${message}`);
  const warn = (line, message) => warnings.push(`Line ${line}: ${message}`);
  const requirements = new Map();
  const tasks = new Map();
  const forecasts = new Set();
  const checklist = new Map();

  // Header and required sections.
  const statuses = lines.flatMap((line, i) => {
    const match = line.match(/^Status:\s*(\S+)\s*$/);
    return match ? [{ value: match[1], line: i + 1 }] : [];
  });
  const status = statuses[0]?.value;
  if (statuses.length !== 1 || !DOC_STATES.includes(status)) {
    error(1, `Expected exactly one document Status: ${DOC_STATES.join(', ')}.`);
  }
  const updated = lines.find(line => /^Last updated:/.test(line));
  if (!updated) error(1, 'Missing Last updated: YYYY-MM-DD.');
  else if (!DATE.test(updated.replace(/^Last updated:\s*/, '').trim())) error(lines.indexOf(updated) + 1, 'Last updated must be YYYY-MM-DD.');
  if (!lines.some(line => /^Baseline:\s*\S/.test(line))) warn(1, 'Missing Baseline: repo root, revision, inspected scope.');
  const sectionIndex = (heading) => lines.findIndex(line => line.trim() === heading);
  for (const heading of REQUIRED_SECTIONS) {
    if (sectionIndex(heading) < 0) error(1, `Missing required section ${heading}.`);
  }
  const checklistHeadings = lines.flatMap((line, i) => (/^## Todo checklist\s*$/.test(line) ? [i] : []));
  if (checklistHeadings.length > 1) error(checklistHeadings[1] + 1, 'More than one ## Todo checklist.');
  const checklistStart = checklistHeadings[0] ?? -1;
  const resumeStart = sectionIndex('## Resume');
  const changeLogStart = sectionIndex('## Change log');

  const list = (value, pattern, line, label, allowNone = false) => {
    if (allowNone && value === 'none') return [];
    const ids = value.split(',').map(s => s.trim());
    if (ids.some(id => !pattern.test(id))) error(line, `${label} must use comma-separated IDs${allowNone ? ' or none' : ''}.`);
    if (new Set(ids).size !== ids.length) error(line, `${label} repeats an ID.`);
    return ids.filter(id => pattern.test(id));
  };

  // Main scan.
  let sprint = null;
  let checklistSprint = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const inChecklist = checklistStart >= 0 && i > checklistStart;
    if (/^#{1,2} /.test(line)) {
      sprint = line.match(/^## (Sprint \d+: .+)$/)?.[1].trim() ?? null;
      if (inChecklist) error(i + 1, 'Todo checklist must be the final section; move other sections above it.');
    }
    if (inChecklist && /^### /.test(line)) {
      checklistSprint = line.match(/^### (Sprint \d+: .+)$/)?.[1].trim() ?? null;
      if (!checklistSprint) error(i + 1, 'Checklist groups must use ### Sprint N: Title.');
    }
    const row = line.match(/^- \[([ xX])\] ((?:T\d+|S\d+-T\d+)):\s*(.+)$/);
    if (row) {
      if (!inChecklist) error(i + 1, 'Task checkboxes belong only in the final Todo checklist.');
      if (!checklistSprint) error(i + 1, 'Checklist task has no sprint group.');
      const text = row[3].trim().match(/^(.*?)(?: \[([a-z_]+)\])?$/);
      const checked = row[1].toLowerCase() === 'x';
      const state = text[2] ?? (checked ? 'done' : 'planned');
      if (!STATES.has(state)) error(i + 1, `Unknown checklist state ${state}.`);
      if (checked !== (state === 'done')) error(i + 1, `${row[2]} checkbox disagrees with its state.`);
      if (checklist.has(row[2])) error(i + 1, `Duplicate checklist task ${row[2]}.`);
      checklist.set(row[2], { title: text[1].trim(), state, sprint: checklistSprint, line: i + 1 });
    }
    if (/\b(?:TODO|TBD|TKTK)\b|\?\?\?/.test(line)) error(i + 1, 'Unresolved placeholder.');
    if (/<[A-Za-z][^>\n]*>/.test(line.replace(/`[^`]*`/g, '')) && !line.trim().startsWith('<!--')) {
      warn(i + 1, 'inspect angle-bracket text for an authoring placeholder.');
    }
    const req = line.match(/^- ((?:FR|NFR)-\d+) \[(required|deferred)\]:\s*(.+)$/);
    if (req) {
      if (!REQ_ID.test(req[1])) error(i + 1, `Invalid requirement ID ${req[1]}.`);
      if (requirements.has(req[1])) error(i + 1, `Duplicate requirement ${req[1]}.`);
      requirements.set(req[1], { state: req[2], line: i + 1 });
    } else if (/^- (?:FR|NFR)-\d+\b/.test(line)) {
      error(i + 1, 'Malformed requirement; expected - FR-001 [required]: behavior (or [deferred]).');
    }
    const forecast = line.match(/^Forecast coverage:\s*(.*)$/);
    if (forecast) list(forecast[1], REQ_ID, i + 1, 'Forecast coverage').forEach(id => forecasts.add(id));
    const task = line.match(/^#### (\S+):\s*(.+)$/);
    if (!task) continue;
    if (!TASK_ID.test(task[1])) { error(i + 1, `Unsupported task ID ${task[1]}.`); continue; }
    if (tasks.has(task[1])) error(i + 1, `Duplicate task ${task[1]}.`);
    const fields = new Map();
    let current = null;
    for (let j = i + 1; j < lines.length && !/^#{1,4} /.test(lines[j]); j++) {
      const field = lines[j].match(FIELD_PATTERN);
      if (field) {
        current = field[1];
        if (fields.has(current)) error(j + 1, `Duplicate ${current} in ${task[1]}.`);
        fields.set(current, { value: field[2], line: j + 1 });
      } else if (current && lines[j].trim()) {
        fields.get(current).value += '\n' + lines[j];
      }
    }
    if (!sprint || inChecklist) error(i + 1, `${task[1]} detail must be under ## Sprint N: Title, before the checklist.`);
    tasks.set(task[1], { fields, line: i + 1, title: task[2].trim(), sprint });
  }

  if (!requirements.size) error(1, 'No default-format requirements found; legacy/custom formats need manual review.');
  if (!tasks.size && !forecasts.size) error(1, 'No tasks or forecast allocations found.');
  for (const [id, row] of checklist) {
    if (!tasks.has(id)) error(row.line, `Checklist references unknown task ${id}.`);
  }

  // Per-task checks.
  const covered = new Set(forecasts);
  for (const [id, task] of tasks) {
    const value = name => task.fields.get(name)?.value.trim() ?? '';
    for (const name of REQUIRED_FIELDS) {
      if (!value(name)) error(task.line, `${id} is missing ${name}.`);
    }
    task.requirements = list(value('Requirements'), REQ_ID, task.line, `${id} Requirements`);
    task.dependencies = list(value('Depends on'), TASK_ID, task.line, `${id} Depends on`, true);
    if (STATUS_FIELDS.some(name => task.fields.has(name))) {
      error(task.line, `${id} has a competing task-local status; move it to the bottom checklist.`);
    }
    const row = checklist.get(id);
    task.state = row?.state;
    if (!row) error(task.line, `${id} is missing from the bottom checklist.`);
    else {
      if (row.title !== task.title) error(row.line, `${id} checklist title differs from its task heading.`);
      if (row.sprint !== task.sprint) error(row.line, `${id} checklist sprint differs from its current detailed sprint.`);
    }

    // Evidence format.
    const evidenceLines = value('Evidence').split('\n').map(s => s.replace(/^-\s*/, '').trim()).filter(Boolean);
    const evidenceIsNone = evidenceLines.length === 0 || (evidenceLines.length === 1 && /^none\b/i.test(evidenceLines[0]));
    const parsedEvidence = evidenceIsNone ? [] : evidenceLines.map(text => ({ text, match: text.match(EVIDENCE_LINE) }));
    task.evidence = parsedEvidence.map(entry => entry.text);
    for (const entry of parsedEvidence) {
      if (!entry.match) warn(task.fields.get('Evidence').line, `${id} evidence line is not "YYYY-MM-DD | what ran | pass|fail|partial | revision": ${entry.text.slice(0, 60)}`);
    }
    if (task.state === 'done' && !parsedEvidence.some(entry => entry.match?.[2] === 'pass')) {
      error(task.line, `${id} is done without a dated pass evidence line.`);
    }
    if (task.state === 'blocked' && !value('Blocker')) error(task.line, `${id} needs a Blocker and resolution action.`);
    if (INACTIVE.has(task.state) && !value('Disposition')) error(task.line, `${id} needs a Disposition.`);

    // Requirement links.
    for (const rid of task.requirements) {
      if (!requirements.has(rid)) error(task.line, `${id} references unknown requirement ${rid}.`);
      else if (!INACTIVE.has(task.state)) {
        covered.add(rid);
        if (requirements.get(rid).state === 'deferred') error(task.line, `${id} actively implements deferred requirement ${rid}.`);
      }
    }
    for (const dep of task.dependencies) {
      if (!tasks.has(dep)) error(task.line, `${id} depends on unknown task ${dep}.`);
      else if (sprintNumber(tasks.get(dep).sprint) > sprintNumber(task.sprint)) {
        warn(task.line, `${id} depends on ${dep}, which is planned in a later sprint.`);
      }
    }

    // Files affected paths.
    if (options.repo) {
      for (const raw of value('Files affected').split('\n')) {
        const item = raw.match(/^-\s+(\S+)/);
        if (!item || /\(new\)|\(proposed\)/.test(raw)) continue;
        const path = item[1].replace(/[`*]/g, '').replace(/[.,;:]+$/, '').split(':')[0];
        if (!path || /[*?{]/.test(path)) continue;
        if (!existsSync(join(options.repo, path))) error(task.fields.get('Files affected').line, `${id} cites ${path}, which does not exist under --repo; mark it (new) or fix the path.`);
      }
    }
  }
  for (const rid of forecasts) {
    if (!requirements.has(rid)) error(1, `Forecast references unknown requirement ${rid}.`);
    else if (requirements.get(rid).state === 'deferred') error(1, `Forecast includes deferred requirement ${rid}.`);
  }
  for (const [rid, req] of requirements) {
    if (req.state === 'required' && !covered.has(rid)) error(req.line, `Required ${rid} has no active task or forecast allocation.`);
  }

  // Dependency graph.
  const visiting = new Set();
  const visited = new Set();
  const visit = id => {
    if (!tasks.has(id) || visited.has(id)) return;
    if (visiting.has(id)) { error(tasks.get(id).line, `Dependency cycle involving ${id}.`); return; }
    visiting.add(id);
    const task = tasks.get(id);
    for (const dep of task.dependencies) {
      visit(dep);
      if (['ready', 'in_progress', 'done'].includes(task.state) && tasks.has(dep) && tasks.get(dep).state !== 'done') {
        error(task.line, `${id} is ${task.state} but prerequisite ${dep} is not done.`);
      }
    }
    visiting.delete(id);
    visited.add(id);
  };
  tasks.forEach((_, id) => visit(id));

  // Executable tasks, in sprint order then document order.
  const executable = [...tasks.entries()]
    .filter(([, t]) => ['planned', 'ready'].includes(t.state) && !t.fields.get('Blocker')?.value.trim() &&
      t.dependencies.every(dep => tasks.get(dep)?.state === 'done'))
    .sort((a, b) => (sprintNumber(a[1].sprint) - sprintNumber(b[1].sprint)) || (a[1].line - b[1].line))
    .map(([id, t]) => ({ id, title: t.title, sprint: t.sprint, state: t.state }));
  const inProgress = [...tasks.entries()].filter(([, t]) => t.state === 'in_progress').map(([id]) => id);

  // Document-state consistency.
  if (status === 'READY' && !executable.length) error(1, 'READY document has no unblocked task with satisfied prerequisites.');
  if (status === 'IN_PROGRESS' && !inProgress.length && ![...tasks.values()].some(t => t.state === 'done')) {
    warn(1, 'IN_PROGRESS document has no in_progress or done task.');
  }
  if (status === 'COMPLETE' && (forecasts.size || [...tasks.values()].some(t => !['done', ...INACTIVE].includes(t.state)))) {
    error(1, 'COMPLETE document still contains unfinished tasks or forecast work.');
  }

  // Resume and Change log.
  if (resumeStart >= 0) {
    const resumeEnd = lines.findIndex((line, i) => i > resumeStart && /^## /.test(line));
    const resume = lines.slice(resumeStart + 1, resumeEnd < 0 ? lines.length : resumeEnd);
    const nextLine = resume.find(line => /^Next task:/.test(line));
    if (!nextLine) error(resumeStart + 1, 'Resume is missing Next task: <ID or none>.');
    else {
      const next = nextLine.replace(/^Next task:\s*/, '').trim().split(/\s/)[0];
      const lineNo = lines.indexOf(nextLine) + 1;
      if (next !== 'none' && !tasks.has(next)) error(lineNo, `Resume Next task ${next} is not a known task.`);
      else if (next !== 'none' && !executable.some(t => t.id === next) && !inProgress.includes(next)) {
        warn(lineNo, `Resume Next task ${next} is not executable now${executable.length ? `; computed next is ${executable[0].id}` : ''}.`);
      } else if (next === 'none' && executable.length && status !== 'COMPLETE') {
        warn(lineNo, `Resume says no next task but ${executable[0].id} is executable.`);
      }
    }
  }
  if (changeLogStart >= 0) {
    const logEnd = lines.findIndex((line, i) => i > changeLogStart && /^## /.test(line));
    const entries = lines.slice(changeLogStart + 1, logEnd < 0 ? lines.length : logEnd).filter(line => /^- \d{4}-\d{2}-\d{2} \|/.test(line));
    if (!entries.length) error(changeLogStart + 1, 'Change log needs at least one "- YYYY-MM-DD | who | what" entry.');
  }

  return {
    ok: errors.length === 0,
    status,
    errors,
    warnings,
    requirements: requirements.size,
    tasks: tasks.size,
    done: [...tasks.values()].filter(t => t.state === 'done').length,
    forecastRequirements: forecasts.size,
    inProgress,
    next: executable,
    ids: { requirements: [...requirements.keys()], tasks: [...tasks.keys()] },
    evidence: Object.fromEntries([...tasks].map(([id, t]) => [id, t.evidence ?? []])),
  };
}

// Compares a roadmap with its previous version. IDs are never renamed or deleted, and
// evidence is append-only, so a missing ID or a missing evidence line is an error.
export function compareWithPrevious(previousSource, currentSource) {
  const before = validateRoadmap(previousSource);
  const after = validateRoadmap(currentSource);
  const errors = [];
  for (const id of before.ids.requirements) {
    if (!after.ids.requirements.includes(id)) {
      errors.push(`History: requirement ${id} existed in the previous version and is gone; keep it, as [deferred] with a rationale if it is dropped.`);
    }
  }
  for (const id of before.ids.tasks) {
    if (!after.ids.tasks.includes(id)) {
      errors.push(`History: task ${id} existed in the previous version and is gone; restore it and mark it [superseded] with a Disposition: line instead of renaming or deleting it.`);
      continue;
    }
    for (const line of before.evidence[id]) {
      if (!after.evidence[id].includes(line)) {
        errors.push(`History: ${id} lost or changed an evidence line; evidence is append-only. Previous line: ${line.slice(0, 80)}`);
      }
    }
  }
  return errors;
}

// Reads the committed version of a file at a git revision, or returns null when git, the
// repository, the revision, or the tracked file is unavailable.
function readCommittedVersion(file, rev) {
  const full = resolve(file);
  try {
    return execFileSync('git', ['-C', dirname(full), 'show', `${rev}:./${basename(full)}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const flags = { repo: null, next: false, json: false, against: null };
  let file = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--repo') flags.repo = resolve(args[++i] ?? '.');
    else if (args[i] === '--next') flags.next = true;
    else if (args[i] === '--json') flags.json = true;
    else if (args[i] === '--against') flags.against = args[++i] ?? 'HEAD';
    else if (!file && !args[i].startsWith('--')) file = args[i];
    else { file = null; break; }
  }
  if (!file) {
    console.error('Usage: node validate-roadmap.mjs <roadmap.md> [--repo <root>] [--next] [--against <rev>] [--json]');
    process.exitCode = 2;
  } else {
    try {
      const source = readFileSync(file, 'utf8');
      const result = validateRoadmap(source, { repo: flags.repo });
      let historyChecked = false;
      if (flags.against) {
        const previous = readCommittedVersion(file, flags.against);
        if (previous === null) {
          result.warnings.push(`History: no committed version of ${file} at ${flags.against}; history check skipped.`);
        } else {
          result.errors.push(...compareWithPrevious(previous, source));
          result.ok = result.errors.length === 0;
          historyChecked = true;
        }
      }
      if (flags.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        for (const e of result.errors) console.error(`ERROR ${e}`);
        for (const w of result.warnings) console.error(`WARN ${w}`);
        console.log(`${result.ok ? 'PASS' : 'FAIL'}: ${result.status ?? 'no status'}; ${result.requirements} requirements, ${result.tasks} tasks (${result.done} done), ${result.forecastRequirements} forecast requirements.${flags.repo ? ' Paths checked.' : ''}${historyChecked ? ` History compared with ${flags.against}.` : ''} Structural checks only; review semantics too.`);
        if (flags.next) {
          if (result.inProgress.length) console.log(`In progress: ${result.inProgress.join(', ')}`);
          console.log(result.next.length
            ? `Next executable: ${result.next.map(t => `${t.id} (${t.sprint}) ${t.title}`).join('\n                 ')}`
            : 'Next executable: none');
        }
      }
      process.exitCode = result.ok ? 0 : 1;
    } catch (e) {
      console.error(`Cannot validate roadmap: ${e.message}`);
      process.exitCode = 2;
    }
  }
}
