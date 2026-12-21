import type { Meter, Config } from "./types";

export function Allowance({
  config,
  provider,
}: {
  config: Config;
  provider: string;
}) {
  const budget = config.budget;
  const items: [string, Meter][] = [
    ["Cloud tasks", budget.tasks],
    ["Sandbox starts", budget.starts],
  ];
  if (provider)
    items.push([provider + " token budget", budget.providers[provider]]);
  return (
    <section className="allowance">
      <b>Daily limits · resets at 00:00 UTC</b>
      {items.map(([title, meter]) => (
        <div key={title}>
          <div className="row">
            <span>{title}</span>
            <span>
              {meter.left.toLocaleString()} / {meter.limit.toLocaleString()}{" "}
              left
            </span>
          </div>
          <progress value={meter.left} max={meter.limit || 1} />
        </div>
      ))}
      <p>
        {provider && (
          <>
            Up to {budget.calls} model requests and{" "}
            {budget.tokens.toLocaleString()} estimated tokens per task.{" "}
          </>
        )}
        Each sandbox stops after {budget.seconds}s. These limits cover Relay
        usage only. Provider charges may apply.
      </p>
    </section>
  );
}
