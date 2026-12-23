import { SceneModuleError } from '@app/scene-module-error';
import { Button } from '@ui-sdk/react/button';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Link } from 'react-router';

interface Props {
  sceneTitle: string;
  children: ReactNode;
}

interface State {
  error: Error | null;
  reloading: boolean;
}

export class SceneErrorBoundary extends Component<Props, State> {
  state: State = { error: null, reloading: false };

  static getDerivedStateFromError(error: Error): State {
    return { error, reloading: false };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[SceneErrorBoundary:${this.props.sceneTitle}]`, error, info.componentStack);
  }

  private handleReset = (): void => {
    if (this.state.error instanceof SceneModuleError) {
      this.setState({ reloading: true });
      void this.state.error.reload();
      return;
    }
    this.setState({ error: null });
  };

  render(): ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    const failedImport = this.state.error instanceof SceneModuleError;
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#07080b] p-6">
        <div className="w-full max-w-lg rounded-2xl border border-white/[0.09] bg-[#0b0d12] p-6">
          <div className="flex items-center gap-2 text-xs font-medium text-[#f28c63]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#f28c63]" />
            <span>{failedImport ? 'Scene failed to load' : 'Scene runtime error'}</span>
          </div>
          <h2 className="mt-2 text-lg font-semibold text-[#eef1f6]">{this.props.sceneTitle}</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#8f98a8]">
            {failedImport
              ? 'The browser could not load the scene code. Reload the page to try again.'
              : 'The graphics runtime threw an unhandled error. Other scenes remain unaffected. Check shader compilation logs or GPU adapter limits below.'}
          </p>

          <pre className="lab-scroll mt-4 max-h-40 overflow-auto rounded-lg border border-white/[0.07] bg-black/50 p-3 font-mono text-xs text-[#c8d0de]">
            {this.state.error.message || String(this.state.error)}
          </pre>

          <div className="mt-5 flex items-center gap-3">
            <Button
              onClick={this.handleReset}
              disabled={this.state.reloading}
              className="cursor-pointer rounded-lg border border-white/[0.12] bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-[#eef1f6] transition-colors hover:bg-white/[0.12]"
            >
              {this.state.reloading ? 'Reloading…' : failedImport ? 'Reload page' : 'Retry scene'}
            </Button>
            <Link
              to="/"
              className="rounded-lg px-3 py-2 text-xs text-[#8f98a8] transition-colors hover:text-white"
            >
              Return to index
            </Link>
          </div>
        </div>
      </div>
    );
  }
}
