"use client";

import type { VideoSpec } from "@filmwright/engine/types";
import * as React from "react";
import { Field, Input } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type Length = VideoSpec["seconds"];

/** The server's length ceiling (`FILMWRIGHT_MAX_SECONDS`); its default until it answers. */
export function useMaxSeconds(): number {
  const [max, setMax] = React.useState(180);
  React.useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((d) => { if (d.maxSeconds) setMax(d.maxSeconds); })
      .catch(() => {});
  }, []);
  return max;
}

/** Target length: a number of seconds, or "auto" to let the content decide. */
export function LengthField({
  value,
  onChange,
  maxSeconds,
  warning,
}: {
  value: Length;
  onChange: (next: Length) => void;
  maxSeconds: number;
  /** Shown instead of the usual hint. */
  warning?: React.ReactNode;
}) {
  const auto = value === "auto";
  // Kept so switching to Auto and back does not lose the number typed.
  const [fixed, setFixed] = React.useState(auto ? 25 : value);
  return (
    <Field
      label="Length"
      hint={warning ?? (auto ? "Runs as long as the content needs." : `Seconds, 5–${maxSeconds}.`)}
    >
      <div className="flex gap-2">
        <Select
          value={auto ? "auto" : "fixed"}
          onValueChange={(v) => {
            if (value !== "auto") setFixed(value);
            onChange(v === "auto" ? "auto" : auto ? fixed : value);
          }}
        >
          <SelectTrigger className={auto ? undefined : "w-[96px] shrink-0"}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">Auto</SelectItem>
            <SelectItem value="fixed">Fixed</SelectItem>
          </SelectContent>
        </Select>
        {!auto && (
          <Input
            type="number"
            min={5}
            max={maxSeconds}
            value={value}
            aria-label="Length in seconds"
            onChange={(e) => onChange(Number(e.target.value))}
          />
        )}
      </div>
    </Field>
  );
}
