import { loadMathJax, PluginSettingTab, renderMath, type Plugin, type SettingDefinitionItem } from 'obsidian';
import { common, macrosFor, readMacros, writeMacros, type Macros } from './macros';

/** The text of the setting, and the commands in it. */
let commands = '';
let own: Macros = new Map();

/** What an export has to replace in the formulas of a paper with these notes. */
export const exportMacros = (texts: string[]) => macrosFor(own, texts);

/** MathJax keeps a definition until Obsidian starts again, for the formulas of all notes. */
const define = (macros: Macros) => void renderMath(writeMacros(macros), false);

function setCommands(text: string): void {
  commands = text;
  own = readMacros(text).macros;
}

/** Teaches MathJax the common commands and those from the settings. */
export function registerMath(plugin: Plugin): void {
  const start = async () => {
    // The first formula waits for MathJax too, but asks for it later.
    const [data] = await Promise.all([plugin.loadData() as Promise<{ commands?: string } | null>, loadMathJax()]);
    setCommands(data?.commands ?? '');
    define(new Map([...common, ...own]));
  };
  start().catch(console.error);
  plugin.addSettingTab(new MathTab(plugin));
}

class MathTab extends PluginSettingTab {
  constructor(private readonly owner: Plugin) {
    super(owner.app, owner);
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        name: 'Your own math commands',
        desc: 'Write one definition on each line. The commands work in the formulas of all notes, and in the exports. Open a note again to see a change. Start Obsidian again after you delete a command.',
        aliases: ['LaTeX', 'macros', 'newcommand', 'preamble'],
        control: {
          type: 'textarea',
          key: 'commands',
          rows: 10,
          placeholder: '\\newcommand{\\R}{\\mathbb{R}}\n\\newcommand{\\set}[1]{\\{#1\\}}\n\\DeclareMathOperator{\\tr}{tr}',
          validate: (text) => {
            const { unknown } = readMacros(text);
            return unknown.length > 0 ? `This is not a definition, so your last change is not saved: ${unknown[0]!}` : undefined;
          },
        },
      },
    ];
  }

  override getControlValue(): string {
    return commands;
  }

  override async setControlValue(_: string, text: string): Promise<void> {
    setCommands(text);
    define(own);
    // The same file holds the trust of the figures.
    const data = (await this.owner.loadData()) as object | null;
    await this.owner.saveData({ ...data, commands });
  }
}
