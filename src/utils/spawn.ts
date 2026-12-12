export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut?: boolean;
}

export type CommandRunner = (args: string[], timeoutMs: number) => Promise<CommandResult>;

export async function spawnWithTimeout(
  binary: string,
  args: string[],
  timeoutMs: number
): Promise<CommandResult> {
  const proc = Bun.spawn([binary, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      proc.kill("SIGKILL");
    } catch {
      try {
        proc.kill();
      } catch {
        // ignore if already exited
      }
    }
  }, timeoutMs);

  try {
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return {
      exitCode: timedOut && exitCode === 0 ? 124 : exitCode,
      stdout,
      stderr,
      timedOut: timedOut || undefined,
    };
  } finally {
    clearTimeout(timer);
  }
}
