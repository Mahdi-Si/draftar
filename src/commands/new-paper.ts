import { FuzzySuggestModal, normalizePath, Notice, type App, type Plugin } from 'obsidian';
import { templates } from '../templates';

type TemplateName = keyof typeof templates;

const NAME = 'New paper';

const text = (template: TemplateName) => `---
paper: ${template}
title: Title of the paper
authors: [First Author, Second Author]
---

> [!abstract]
> Say in a few sentences what the paper shows and why it matters.

## Introduction ^sec-introduction

A line of the form $y = mx + b$ is the simplest model of a measurement. The best line has the smallest squared error, which [[#^eq-error]] defines.

$$
E(m, b) = \\sum_{i=1}^{n} (y_i - m x_i - b)^2
$$

^eq-error
`;

class TemplateModal extends FuzzySuggestModal<TemplateName> {
  constructor(
    app: App,
    private readonly choose: (template: TemplateName) => void,
  ) {
    super(app);
    this.setPlaceholder('Choose a template for the paper');
  }

  getItems(): TemplateName[] {
    return Object.keys(templates) as TemplateName[];
  }

  getItemText(template: TemplateName): string {
    return templates[template].name;
  }

  onChooseItem(template: TemplateName): void {
    this.choose(template);
  }
}

/** Creates the note beside the active one, or in the vault root when no note is open. */
async function create(app: App, template: TemplateName): Promise<void> {
  const { vault, workspace } = app;
  const folder = workspace.getActiveFile()?.parent ?? vault.getRoot();
  const pathOf = (name: string) => normalizePath(`${folder.path}/${name}.md`);
  let path = pathOf(NAME);
  // The disk knows if the case of a name matters, and it has files that the vault does not show.
  for (let n = 2; await vault.adapter.exists(path); n++) path = pathOf(`${NAME} ${n}`);
  // This rejects when the file exists, so it never overwrites one.
  const file = await vault.create(path, text(template));
  await workspace.getLeaf(false).openFile(file, { active: true, state: { mode: 'source' } });
}

export function registerNewPaper(plugin: Plugin): void {
  const { app } = plugin;
  plugin.addCommand({
    id: 'new-paper',
    name: 'New paper',
    callback: () => {
      new TemplateModal(app, (template) => {
        create(app, template).catch((error: unknown) => {
          console.error(error);
          new Notice(`Draftar could not create the paper. ${error instanceof Error ? error.message : ''}`);
        });
      }).open();
    },
  });
}
