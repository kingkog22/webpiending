import { describe, expect, it } from "vitest";
import { EXPRESSIONS, sanitizeLook } from "./character";
import { DEFAULT_LOOK, type CharacterLook } from "@/components/room/Character";
import { useStore } from "./store";

describe("retired surprised expression", () => {
  const legacy = { ...DEFAULT_LOOK, expression: "surprised", hair: "curly", eyeShape: "round" } as unknown as CharacterLook;

  it("keeps exactly the eight existing expression options", () => {
    expect(EXPRESSIONS.map((e) => e.id)).toEqual(["default", "smile", "cry", "angry", "blank", "excited", "hungry", "sleepy"]);
  });

  it("falls back to default without changing other appearance fields", () => {
    expect(sanitizeLook(legacy)).toEqual({ ...legacy, expression: "default" });
    for (const { id } of EXPRESSIONS) {
      const look = { ...DEFAULT_LOOK, expression: id };
      expect(sanitizeLook(look)).toEqual(look);
    }
  });

  it("migrates all saved users without changing unrelated data", async () => {
    const saved = {
      ...useStore.getState(),
      characterLooks: { me: legacy, friend: { ...legacy }, other: { ...DEFAULT_LOOK, expression: "cry" } },
    };
    const migrate = useStore.persist.getOptions().migrate;
    expect(migrate).toBeDefined();
    if (!migrate) return;
    const migrated = await migrate(saved, 5);
    expect(migrated).toEqual({
      ...saved,
      ownedFashion: ["hat:beanie"],
      characterLooks: {
        me: { ...legacy, expression: "default" },
        friend: { ...legacy, expression: "default" },
        other: saved.characterLooks.other,
      },
    });
    expect(legacy.expression).toBe("surprised");
  });
});