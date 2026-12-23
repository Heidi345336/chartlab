// Keeps one broken chart from blanking the whole page: shows a short note in that pane instead.
import { Component, type ReactNode } from "react";

interface Props { children: ReactNode; label: string; resetKey: string }
interface State { error: string | null; key: string }

export class ChartGuard extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey };
  static getDerivedStateFromError(e: unknown): Partial<State> { return { error: e instanceof Error ? e.message : String(e) }; }
  static getDerivedStateFromProps(p: Props, s: State): Partial<State> | null { return p.resetKey !== s.key ? { key: p.resetKey, error: null } : null; }
  componentDidCatch(e: unknown): void { console.error(`${this.props.label} chart failed`, e); }
  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return <div className="chart-guard"><b>{this.props.label} chart hit an error.</b><span>{this.state.error}</span><button onClick={() => this.setState({ error: null })}>Try again</button></div>;
  }
}
