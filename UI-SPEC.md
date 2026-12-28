# NuxPilot UI spec (overrides PLAN.md section 4 where they differ)

Modelled on the publicly documented behaviour of ChatGPT Skydive. Our own name, icons, colours and code.
No OpenAI logos, assets or extracted code.

Sources (read 2026-12-28):
- https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows
- https://learn.chatgpt.com/docs/features/skydive

## Panel
- Small floating panel at the top centre of the screen. Can be dragged to either top corner.
- Text field with a microphone button. Voice and typing can be switched at any time.
- Ctrl+Space opens or minimises it (user can change the shortcut).
- X minimises. Quit is in the tray menu.
- The person can give new instructions while a task runs, without stopping it.

## On screen
- Pointer, drawings and short notes drawn over other apps.
- Each drawing shows an X on hover. "Clear" by voice or text removes them.
- A separate agent cursor shows what the app is doing when it acts.

## Control
- Stop button ends the current task and keeps the panel open.
- Esc twice within one second stops the task.
- Moving the mouse or typing pauses actions.
- Mute button stops listening.

## Settings
- Provider and model (PLAN.md connect flow), shortcut, custom instructions,
  action speed (Deliberate, Balanced, Fast), memory reset.

## First run
- Step-by-step setup: screen access, control access, microphone (skippable), shortcut.
