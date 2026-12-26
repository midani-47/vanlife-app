/** A safety net: if one screen stumbles over something unexpected, the map and the tabs keep working. */
import { Component, type ReactNode } from 'react'
import { config } from '../config'

type Props = { /** changes with the screen, and a new screen gets a new chance */ id: string; children: ReactNode }

export class Net extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidUpdate(before: Props) {
    if (this.state.failed && before.id !== this.props.id) this.setState({ failed: false })
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="failed" role="alert">
        <h1>This screen did not open</h1>
        <p>That is a mistake in the app, not yours. Your van, trips and journal are still on this device.</p>
        <button type="button" className="button" onClick={() => location.reload()}>Try again</button>
        <p className="note">Does it happen again? <a href={`${config().repository}/issues`}>Tell us on GitHub</a>.</p>
      </div>
    )
  }
}
