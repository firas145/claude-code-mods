// The definition box. Runs in the UI, not the hooks module: it can see the
// mouse over its own region and tells the mod via `post`:
//   { hover: true }  mouse entered  -> mod pauses the hide timer
//   { hover: false } mouse left     -> mod restarts the hide timer
//   { close: true }  clicked        -> mod closes the box
import type { ClientModule } from 'claude-code'

type Props = { term: string; text: string; isLoading: boolean }
type State = { isHovered: boolean }

const Card: ClientModule<Props, State> = (props, surface) => {
  const { Box, Text } = surface.elements

  if (surface.state === undefined) {
    surface.setState({ isHovered: false })
    surface.onPointer(ev => {
      if (ev.type === 'enter') {
        surface.setState({ isHovered: true })
        surface.post({ hover: true })
      } else if (ev.type === 'leave') {
        surface.setState({ isHovered: false })
        surface.post({ hover: false })
      } else if (ev.type === 'up') {
        surface.post({ close: true })
      }
    })
  }

  const isHovered = surface.state?.isHovered ?? false

  return Box({
    flexDirection: 'column',
    borderStyle: 'round',
    borderColor: isHovered ? 'cyan' : 'gray',
    paddingX: 1,
    children: [
      Text({ bold: true, color: 'cyan', children: props.term }),
      Text({
        dimColor: props.isLoading,
        children: props.isLoading ? 'Looking up…' : props.text,
      }),
    ],
  })
}

export default Card
