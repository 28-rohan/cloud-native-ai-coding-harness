import { useState } from "react";
import type { Config } from "./types";
import { api } from "./api";

export function ProviderAccess({ config }: { config: Config }) {
  const [repo, setRepo] = useState(""),
    [provider, setProvider] = useState("gemini"),
    [result, setResult] = useState("");
  return (
    <>
      <label>
        Revoke private repository access
        <input
          placeholder="owner/repository"
          value={repo}
          onChange={(event) => setRepo(event.target.value)}
        />
      </label>
      <select
        aria-label="Provider"
        value={provider}
        onChange={(event) => setProvider(event.target.value)}
      >
        {config.providers.map((option) => (
          <option key={option.id}>{option.id}</option>
        ))}
      </select>
      <button
        className="mini"
        disabled={!/^[\w.-]+\/[\w.-]+$/.test(repo)}
        onClick={async () => {
          try {
            await api(
              "repositories/" + repo + "/providers/" + provider,
              undefined,
              "DELETE",
            );
            setResult("Provider access revoked");
          } catch (event) {
            setResult((event as Error).message);
          }
        }}
      >
        Revoke provider access
      </button>
      {result && <p>{result}</p>}
    </>
  );
}
