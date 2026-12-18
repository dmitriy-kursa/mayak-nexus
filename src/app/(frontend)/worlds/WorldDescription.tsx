import {
  RichText,
  type JSXConvertersFunction,
} from "@payloadcms/richtext-lexical/react";
import { Fragment } from "react";
import type { Entity, World } from "@/payload-types";
import {
  parseClosedFragments,
  splitClosedMarkers,
} from "@/lib/closedFragments";
import { Redaction } from "./Redaction";

import styles from "./worlds.module.css";

export function WorldDescription({
  data,
  source,
}: {
  data: NonNullable<World["description"] | Entity["body"]>;
  source?: string | null;
}) {
  const fragments = parseClosedFragments(source);
  const converters: JSXConvertersFunction = ({ defaultConverters }) => ({
    ...defaultConverters,
    text: (args) => {
      const renderText = defaultConverters.text;
      if (typeof renderText !== "function") return null;
      const parts = splitClosedMarkers(args.node.text);
      if (parts.length === 1) return renderText(args);
      return parts.map((part, index) => {
        if ("text" in part)
          return (
            <Fragment key={index}>
              {renderText({ ...args, node: { ...args.node, text: part.text } })}
            </Fragment>
          );
        const text = fragments?.get(part.key);
        return text ? (
          <mark className={styles.disclosed} key={index}>
            {text}
          </mark>
        ) : (
          <Redaction key={index} />
        );
      });
    },
  });
  return <RichText data={data} converters={converters} />;
}
