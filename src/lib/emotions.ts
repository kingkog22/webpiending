import type { EmotionId } from "./ai/analyzer";

export const EMOTIONS: Record<EmotionId, { name: string; face: string; cheek: string }> = {
  joy: { name: "기쁨", face: "#ffe58f", cheek: "#ffb3a7" },
  calm: { name: "평온", face: "#bfeedd", cheek: "#ffc4c4" },
  excited: { name: "설렘", face: "#ffd0b5", cheek: "#ff9fb0" },
  sad: { name: "슬픔", face: "#c7dffb", cheek: "#e8c7f0" },
  angry: { name: "화남", face: "#ffc2cc", cheek: "#ff8f9f" },
  tired: { name: "피곤", face: "#dcd2f5", cheek: "#f4c2d8" },
};
