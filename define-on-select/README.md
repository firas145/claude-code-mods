# define-on-select

Highlight a word or short phrase (up to 5 words) from the chat and a short explanation appears above the prompt, using the surrounding message for context. It checks the highlight every 0.15s, triggers once it has stayed the same for about 1s, and makes one model call per new highlight (cached). It hides 5s after appearing; hovering the box pauses that, clicking it closes it. `/define on|off` toggles it. In `/config`, `define-on-select.model` picks the model (haiku by default) and `define-on-select.prompt` edits the instructions (empty = default).
