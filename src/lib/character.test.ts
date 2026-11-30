import { describe, expect, it } from "vitest";
import { EXPRESSIONS, sanitizeLook } from "./character";
import { DEFAULT_LOOK, type CharacterLook } from "@/components/room/Character";
import { useStore } from "./store";

describe("character expressions and retired look sanitization", () => {
  const legacy = { ...DEFAULT_LOOK, expression: "retired_expr", hair: "curly", eyeShape: "round" } as unknown as CharacterLook;

  it("keeps the 11 expression options including heart, surprised, and blep", () => {
    expect(EXPRESSIONS.map((e) => e.id)).toEqual([
      "default",
      "smile",
      "heart",
      "cry",
      "angry",
      "blank",
      "excited",
      "hungry",
      "sleepy",
      "surprised",
      "blep",
    ]);
  });

  it("falls back to default expression and short hair for retired values without changing other appearance fields", () => {
    expect(sanitizeLook(legacy)).toEqual({ ...legacy, expression: "default", hair: "short" });
    for (const { id } of EXPRESSIONS) {
      const look = { ...DEFAULT_LOOK, expression: id };
      expect(sanitizeLook(look)).toEqual(look);
    }
  });

  it("migrates all saved users without changing unrelated data", async () => {
    const v5Legacy = { ...DEFAULT_LOOK, expression: "surprised", hair: "curly", eyeShape: "round" } as unknown as CharacterLook;
    const saved = {
      ...useStore.getState(),
      characterLooks: { me: v5Legacy, friend: { ...v5Legacy }, other: { ...DEFAULT_LOOK, expression: "cry" } },
    };
    const migrate = useStore.persist.getOptions().migrate;
    expect(migrate).toBeDefined();
    if (!migrate) return;
    const migrated = await migrate(saved, 5);
    expect(migrated).toEqual({
      ...saved,
      ownedFashion: ["hat:beanie"],
      characterLooks: {
        me: { ...v5Legacy, expression: "default" },
        friend: { ...v5Legacy, expression: "default" },
        other: saved.characterLooks.other,
      },
    });
    expect(v5Legacy.expression).toBe("surprised");
  });
});