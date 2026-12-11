import { InfoTip } from "./info-tip";
import { glossaryText } from "@/lib/glossary";

/** Plain tooltip for a metric label, from the glossary (en/ar). Renders nothing for an unknown key; a unit test keeps every used key defined. */
export function MT({ k, l }: { k: string; l: string }) {
  const text = glossaryText(k, l);
  return text ? <InfoTip text={text} label={l === "ar" ? "شرح المقياس" : "What this means"} /> : null;
}
