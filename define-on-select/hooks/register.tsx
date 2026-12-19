import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Definition } from '../types'

const POLL_MS = 150 // cheap local check: "did the highlight change?" (fast, to catch drags)
const MAX_WORDS = 5
const MAX_CHARS = 60
const HIDE_MS = 5_000 // box hides 5s after it appears; mouse over it pauses that
const CONTEXT_CHARS = 600 // text taken on each side of the term, unless wordsBefore / wordsAfter are set
const SETTLE_CHECKS = 7 // unchanged for 7 checks (~1s) = done highlighting
// Defaults; /config changes them (userConfig in plugin.json).
const DEFAULT_MODEL = 'haiku'
const DEFAULT_PROMPT =
  'Explain what a term means to a developer in plain, simple words, like a colleague answering "what does that mean?". One or two short sentences, straight to the point. No dictionary style (no "refers to", "is defined as", part of speech), no preamble, no markdown. Use the passage only to pick the right meaning; never mention the passage, the text or the context.'

// Automatic mode for this session: starts from the `auto` option, `/define on|off` flips it.
const isOn = atom({ plugin: 'define-on-select', key: 'isOn' } as const, true)
const current = atom({ plugin: 'define-on-select', key: 'current' } as const, null, {
  shape: 'def-1',
})

let hideTimer: Timer | undefined
let isHovered = false

// Hide timer: (re)started when a definition shows or the mouse leaves the
// box; stopped while the mouse is over it.
function stopHide() {
  hideTimer?.cancel()
  hideTimer = undefined
}
async function close($: EngineInterface) {
  stopHide()
  isHovered = false
  await update($, current, () => null)
}
function startHide($: EngineInterface) {
  stopHide()
  if (isHovered) return
  hideTimer = $.clock.after(HIDE_MS, () => void close($))
}

export const register: Register = (on, options) => {
  const auto = String(options.auto ?? 'on') !== 'off'
  const model = String(options.model || DEFAULT_MODEL)
  const prompt = String(options.prompt ?? '').trim() || DEFAULT_PROMPT
  // Words of context on each side; unset = CONTEXT_CHARS characters.
  const words = (v: unknown) => {
    const n = Number(v)
    return v === undefined || v === null || v === '' || !Number.isFinite(n) || n < 0 ? undefined : Math.floor(n)
  }
  const wordsBefore = words(options.wordsBefore)
  const wordsAfter = words(options.wordsAfter)
  // Module memory: resets on reload, which is fine for a cache.
  const cache = new Map<string, string>()
  let seen = '' // highlight from the previous check
  let still = 0 // how many checks in a row it has stayed the same
  let shown = '' // term currently defined (or being defined)
  // Set by session.start: define the current selection now (ctrl+alt+d, /define).
  let defineNow: (() => Promise<void>) | undefined

  const clean = (t: string) => t.trim().replace(/\s+/g, ' ')
  const isShort = (t: string) =>
    t.length > 0 && t.length <= MAX_CHARS && t.split(' ').length <= MAX_WORDS
  // Don't send what looks like a password, key or token to the model: one
  // "word" of 16+ chars mixing letters with digits/symbols, or a known prefix.
  const looksSecret = (t: string) =>
    /^(sk-|ghp_|gho_|github_pat_|xox[abp]-|AKIA|AIza|eyJ)/.test(t) ||
    (!t.includes(' ') && t.length >= 16 && /[A-Za-z]/.test(t) && /[\d\W_]/.test(t) && !/^[\w.-]+\.[a-z]{2,}$/i.test(t) && !/^[a-z]+([_-][a-z]+)+$/i.test(t))

  // Main loop only (agentId absent); subagents don't count.
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      // Sending a message clears the definition box.
      shown = ''
      await update($, current, () => null)
    }
    return next(e)
  })

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'define',
      description: 'Define the highlighted text; /define on | off turns automatic mode on or off',
      argumentHint: '[on | off]',
    })
    await update($, isOn, () => auto)

    const show = (def: Definition | null) => update($, current, () => def)

    // Show the finished definition, then hide it after a reading-time delay.
    const showFinal = async (term: string, text: string) => {
      await show({ term, text, isLoading: false })
      startHide($)
    }

    // Find the message the highlight came from: the newest of the last 30
    // messages that contains the term. Return a window of text around it
    // (not the whole message) to keep the lookup small and cheap: wordsBefore /
    // wordsAfter words on each side if set, else CONTEXT_CHARS characters.
    const findContext = async (term: string): Promise<string> => {
      const msgs = await $.session.messages({ last: 30 })
      if ('deny' in msgs) return ''
      const needle = term.toLowerCase()
      for (const m of [...msgs].reverse()) {
        const body = clean(m.text ?? '') // same spacing as the highlight
        const at = body.toLowerCase().indexOf(needle)
        if (at === -1) continue
        const end = at + term.length
        const before =
          wordsBefore === undefined
            ? body.slice(Math.max(0, at - CONTEXT_CHARS), at)
            : wordsBefore === 0 ? '' : body.slice(0, at).split(' ').slice(-wordsBefore - 1).join(' ')
        const after =
          wordsAfter === undefined
            ? body.slice(end, end + CONTEXT_CHARS)
            : wordsAfter === 0 ? '' : body.slice(end).split(' ').slice(0, wordsAfter + 1).join(' ')
        return before + body.slice(at, end) + after
      }
      return ''
    }

    const lookup = async (term: string, context: string) => {
      shown = term
      // Same word in a different message can mean something else: cache per context.
      const key = `${term.toLowerCase()}\n${context}`
      const hit = cache.get(key)
      if (hit) return showFinal(term, hit)

      await show({ term, text: '', isLoading: true })
      const r = await $.model.complete({
        model,
        effort: 'low',
        maxTokens: 150,
        timeoutMs: 15000,
        system: prompt,
        prompt: context
          ? `Passage:\n\"\"\"\n${context}\n\"\"\"\n\nDefine "${term}" as used in this passage.`
          : `Define "${term}".`,
      })
      const text = r.isAnswered ? r.text.trim() : `(lookup failed: ${r.reason})`
      if (r.isAnswered) cache.set(key, text)
      // Only show it if the person hasn't moved on to another highlight.
      if (shown === term) await showFinal(term, text)
    }

    const onHighlight = async (text: string) => {
      if (!isShort(text) || looksSecret(text) || !(await read($, isOn))) return
      // Only text that appears in the chat (last 30 messages) counts.
      const context = await findContext(text)
      if (!context) return
      await lookup(text, context)
    }

    // Asked for (ctrl+alt+d or /define): define the selection now, whatever the automatic mode.
    defineNow = async () => {
      const sel = await $.ui.selection()
      const text = clean(sel?.text ?? '')
      if (!text) return void (await $.ui.toast('Select a word or short phrase first'))
      if (!isShort(text)) return void (await $.ui.toast(`Select at most ${MAX_WORDS} words`))
      if (looksSecret(text)) return void (await $.ui.toast('That looks like a key or token, so it is not sent'))
      seen = text
      still = SETTLE_CHECKS // the automatic check won't fire again for this highlight
      await lookup(text, await findContext(text))
    }

    // Poll Claude Code's own highlight.
    const tick = async () => {
      if (!(await read($, isOn))) return
      const sel = await $.ui.selection()
      const text = clean(sel?.text ?? '')

      if (!text) {
        // Highlight cleared: close the box right away. Clearing `shown` also
        // drops a lookup still in flight, so it won't appear afterwards.
        seen = ''
        still = 0
        shown = ''
        if (await read($, current)) await show(null)
        return
      }

      // No mouse-release signal exists, so "done highlighting" means the
      // highlight stayed the same for ~1s. One model call per new highlight.
      still = text === seen ? still + 1 : 0
      seen = text
      if (still === SETTLE_CHECKS - 1) await onHighlight(text)
    }

    $.clock.every(POLL_MS, () => void tick())

    return next(e)
  })

  on('command.run', { command: 'define' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg !== 'on' && arg !== 'off') {
      await defineNow?.()
      return {}
    }
    const isAuto = arg === 'on'
    await update($, isOn, () => isAuto)
    return { text: `Automatic define is ${isAuto ? 'on' : 'off'} for this session. ctrl+alt+d or /define still define a highlight.` }
  })

  // ctrl+alt+d at the prompt (Rex can send it for cmd+shift+d): define the selection now.
  // Answered at once (the key is taken); the lookup runs on its own.
  on('ui.key', { component: 'Prompt', key: 'd' }, ($, e, next) => {
    if (!(e.ctrl && e.meta)) return next(e)
    void defineNow?.()
    return {}
  })

  // Messages from the box (card.tsx): mouse in/out, click.
  on('ui.message', { element: 'define-card' }, async ($, e) => {
    const data = e.data as { hover?: boolean; close?: boolean } | null
    if (data?.close) {
      shown = (await read($, current))?.term ?? shown // don't pop straight back
      await close($)
    } else if (data?.hover === true) {
      isHovered = true
      stopHide()
    } else if (data?.hover === false) {
      isHovered = false
      if (await read($, current)) startHide($)
    }
    return {}
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const def = await read($, current)
    if (!def) return next(e)

    const width = Math.max(20, e.props.bodyColumns ?? 80)
    const els = $.ui.resolve(e)

    // Hover-aware box where the surface supports it (the terminal does).
    if ('Client' in els) {
      const { Client } = els
      return <Client key="define-card" module="./card.tsx" props={def} width={width} />
    }

    // Elsewhere: a plain box (no hover pause).
    const { Box, Text } = els
    return (
      <Box flexDirection="column" borderStyle="round" paddingX={1} width={width}>
        <Text bold color="cyan">{def.term}</Text>
        <Text dimColor={def.isLoading}>{def.isLoading ? 'Looking up…' : def.text}</Text>
      </Box>
    )
  })
}
