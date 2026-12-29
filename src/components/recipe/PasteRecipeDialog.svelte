<script>
  /**
   * Paste an ingredient list, a method or both into the recipe editor
   * (cooktrace#128). Shows what it will add before adding it; the reading is
   * lib/paste-recipe.js. Dispatches `add` with { groups, steps }.
   */
  import { createEventDispatcher } from 'svelte';
  import { _ } from 'svelte-i18n';
  import { fade } from 'svelte/transition';
  import { closeOnBack } from '../../lib/back-stack.js';
  import { portal } from '../../lib/portal.js';
  import { parsePastedRecipe, groupRows, listTextFromHtml } from '../../lib/paste-recipe.js';

  export let open = false;
  /** What text without a heading is: 'ingredients' or 'steps'. */
  export let start = 'ingredients';

  const dispatch = createEventDispatcher();
  let text = '';
  let flips = new Set();
  let field;
  $: if (open) reset();
  function reset() { text = ''; flips = new Set(); }

  $: result = parsePastedRecipe(text, { start, flips });
  $: groups = groupRows(result.rows);
  $: ingredientCount = groups.reduce((n, g) => n + g.items.length, 0);
  $: stepCount = result.steps.length;

  function close() { open = false; }
  // A tap beside the dialog must not throw away what was pasted.
  function backdrop() { if (!text.trim()) close(); }

  function onPaste(e) {
    const html = e.clipboardData?.getData('text/html');
    if (!html) return;
    const listed = listTextFromHtml(new DOMParser().parseFromString(html, 'text/html'));
    if (!listed) return;
    e.preventDefault();
    field.setRangeText(listed, field.selectionStart, field.selectionEnd, 'end');
    text = field.value;
  }

  function flip(key) {
    const next = new Set(flips);
    if (next.has(key)) next.delete(key); else next.add(key);
    flips = next;
  }

  function add() {
    dispatch('add', { groups, steps: result.steps });
    close();
  }
</script>

{#if open}
  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <!-- svelte-ignore a11y-no-static-element-interactions -->
  <div class="backdrop" use:portal use:closeOnBack={close} on:click={backdrop} transition:fade={{ duration: 120 }}>
    <!-- svelte-ignore a11y-click-events-have-key-events -->
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="paste-recipe-title" tabindex="-1" on:click|stopPropagation>
      <h3 id="paste-recipe-title">{start === 'steps' ? $_('paste_recipe.title_steps') : $_('paste_recipe.title_ingredients')}</h3>
      <p class="hint">{$_('paste_recipe.hint')}</p>
      <div class="body" class:filled={text.trim()}>
        <!-- svelte-ignore a11y-autofocus -->
        <textarea class="input" dir="auto" autofocus spellcheck="false"
          bind:this={field} bind:value={text} on:paste={onPaste}
          aria-label={$_('paste_recipe.text')}
          placeholder={start === 'steps' ? $_('paste_recipe.ph_steps') : $_('paste_recipe.ph_ingredients')}></textarea>

        {#if text.trim()}
          <div class="preview" aria-live="polite">
            {#if result.rows.length}
              <h4>{$_('recipe_editor_ct.ingredients')} <span class="count">{ingredientCount}</span></h4>
              <ul class="rows">
                {#each result.rows as r (r.key)}
                  <li class:section={r.section} dir="auto">
                    <span class="what">
                      {#if r.section}{r.name}{:else}
                        {#if r.qty || r.unit}<span class="amount">{[r.qty, r.unit].filter(Boolean).join(' ')}</span>{/if}
                        <span class="name">{r.name}</span>{#if r.note}<span class="note">{r.note}</span>{/if}
                      {/if}
                    </span>
                    {#if r.section || !(r.qty || r.unit)}
                      <button type="button" class="flip" on:click={() => flip(r.key)}
                        title={r.section ? $_('paste_recipe.make_ingredient') : $_('paste_recipe.make_section')}
                        aria-label={r.section ? $_('paste_recipe.make_ingredient') : $_('paste_recipe.make_section')}>
                        <span class="material-symbols-rounded">{r.section ? 'format_list_bulleted' : 'title'}</span>
                      </button>
                    {/if}
                  </li>
                {/each}
              </ul>
            {/if}
            {#if stepCount}
              <h4>{$_('recipe_editor_ct.steps')} <span class="count">{stepCount}</span></h4>
              <ol class="steps">
                {#each result.steps as s, i (i)}
                  <li dir="auto">
                    <span class="num">{i + 1}</span>
                    <span class="step">{#if s.title}<strong>{s.title}</strong>{/if}{#if s.text}<span class="step-text">{s.text}</span>{/if}</span>
                  </li>
                {/each}
              </ol>
            {/if}
            {#if !ingredientCount && !stepCount}<p class="hint">{$_('paste_recipe.nothing')}</p>{/if}
            {#if result.skipped.length}
              <p class="hint left-out">{$_('paste_recipe.left_out', { values: { names: result.skipped.join(', ') } })}</p>
            {/if}
          </div>
        {/if}
      </div>
      <div class="actions">
        <button class="btn btn-secondary" on:click={close}>{$_('recipe_editor_ct.cancel')}</button>
        <button class="btn btn-primary" disabled={!ingredientCount && !stepCount} on:click={add}>{$_('paste_recipe.add')}</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed; inset: 0; z-index: 1200;
    background: rgba(0, 0, 0, 0.5);
    display: flex; align-items: center; justify-content: center;
    padding: calc(16px + var(--safe-top, 0px)) 16px calc(16px + var(--safe-bottom, 0px));
  }
  .modal {
    background: var(--surface-1); border: 1px solid var(--border); border-radius: var(--radius-lg);
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.3);
    padding: 20px; width: 100%; max-width: 860px; max-height: 100%;
    display: flex; flex-direction: column; gap: 12px;
  }
  h3 { margin: 0; font-size: 1.05rem; }
  .hint { margin: 0; color: var(--text-3); font-size: 0.85rem; }
  .body { display: grid; gap: 14px; min-height: 0; overflow-y: auto; }
  textarea { width: 100%; min-height: 220px; resize: none; font: inherit; font-size: 0.9rem; line-height: 1.45; }
  .preview { min-width: 0; }
  h4 { margin: 0 0 6px; font-size: 0.9rem; }
  .steps + h4, .rows + h4 { margin-top: 16px; }
  .count { color: var(--text-3); font-weight: 500; margin-inline-start: 4px; }
  ul, ol { list-style: none; margin: 0; padding: 0; }
  .rows li {
    display: flex; align-items: center; gap: 8px; min-height: 36px;
    border-bottom: 1px solid var(--border); font-size: 0.9rem;
  }
  .rows li.section { font-weight: 700; color: var(--accent); margin-top: 8px; }
  .rows li:first-child { margin-top: 0; }
  .what { flex: 1; min-width: 0; padding: 6px 0; overflow-wrap: anywhere; }
  .amount { font-weight: 600; margin-inline-end: 4px; }
  .note { color: var(--text-3); font-size: 0.82rem; margin-inline-start: 8px; }
  .flip {
    flex: none; width: 36px; height: 36px; display: grid; place-items: center;
    background: none; border: 0; border-radius: var(--radius-md); color: var(--text-3); cursor: pointer;
  }
  .flip:hover, .flip:focus-visible { color: var(--accent); background: var(--surface-2); }
  .flip .material-symbols-rounded { font-size: 18px; }
  .steps li { display: flex; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 0.9rem; }
  .num { flex: none; color: var(--accent); font-weight: 700; min-width: 1.2em; text-align: end; }
  .step { min-width: 0; overflow-wrap: anywhere; }
  .step strong { display: block; }
  .step-text { white-space: pre-line; color: var(--text-2); }
  .left-out { margin-top: 12px; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; }
  @media (min-width: 760px) {
    .modal { height: min(640px, 100%); }
    .body { flex: 1; overflow: hidden; }
    .body.filled { grid-template-columns: 1fr 1fr; }
    textarea { height: 100%; }
    .preview { overflow-y: auto; padding-inline-end: 6px; }
  }
  @media (max-width: 759px) {
    .filled textarea { min-height: 130px; }
  }
</style>
