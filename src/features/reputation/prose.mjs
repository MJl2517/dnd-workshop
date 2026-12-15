import markdown from '../../renderer/vendor/markdown-it.mjs';
import { encode, icon } from '../../renderer/ui/markup.mjs';

const parser = markdown({ html: false, linkify: false, breaks: true, typographer: false });
// Local notes can display text and confirmed faction references without loading media.
parser.renderer.rules.link_open = () => '<span class="rep-external-ref">';
parser.renderer.rules.link_close = () => '</span>';
parser.renderer.rules.image = (tokens, index) => encode(tokens[index].content);
parser.inline.ruler.before('link', 'faction_reference', (state, silent) => {
  if (!state.src.startsWith('[[', state.pos)) return false;
  const end = state.src.indexOf(']]', state.pos + 2);
  if (end === -1 || end - state.pos > 350) return false;
  const [target, alias] = state.src.slice(state.pos + 2, end).split('|', 2);
  const id = /^(?:faction|organization):([a-z0-9-]+)$/i.exec(target.trim())?.[1];
  if (!id) return false;
  if (!silent) state.push('faction_reference', '', 0).meta = { id, alias };
  state.pos = end + 2;
  return true;
});
parser.renderer.rules.faction_reference = (tokens, index, _options, env) => {
  const { id, alias } = tokens[index].meta;
  const faction = env.factions?.find(item => item.id === id);
  return faction ? `<button type="button" class="plain rep-inline-link" data-faction-open="${encode(id)}">${icon('link')}${encode(alias || faction.name)}</button>` :
    `<span class="muted" title="Связанная фракция недоступна">${encode(alias || 'Связанная фракция')}</span>`;
};

export const renderProse = (text, factions) => parser.render(text, { factions });
