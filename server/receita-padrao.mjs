import { PRESCRIPTION_TYPES } from "./dcb.mjs";
import { safeJsonParse } from "./db.mjs";

export function sanitizePrescriptionItems(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      const activeIngredient = String(item?.activeIngredient || "").trim().slice(0, 160);
      const medication = String(item?.medication || item?.name || item?.drug || activeIngredient || "").trim().slice(0, 160);
      const rawType = String(item?.prescriptionType || "simples").trim();
      const prescriptionType = PRESCRIPTION_TYPES.has(rawType) ? rawType : "simples";
      return {
        medication,
        dcbCode: String(item?.dcbCode || "").trim().slice(0, 20),
        activeIngredient,
        concentration: String(item?.concentration || "").trim().slice(0, 60),
        pharmaceuticalForm: String(item?.pharmaceuticalForm || "").trim().slice(0, 60),
        dosage: String(item?.dosage || "").trim().slice(0, 120),
        route: String(item?.route || "").trim().slice(0, 40),
        frequency: String(item?.frequency || "").trim().slice(0, 120),
        duration: String(item?.duration || "").trim().slice(0, 120),
        quantity: String(item?.quantity || "").trim().slice(0, 60),
        continuousUse: Boolean(item?.continuousUse),
        prescriptionType,
        anvisaList: String(item?.anvisaList || "").trim().slice(0, 60),
        notificationNumber: String(item?.notificationNumber || "").trim().slice(0, 40),
        instructions: String(item?.instructions || "").trim().slice(0, 300),
        overrideReason: String(item?.overrideReason || "").trim().slice(0, 300),
      };
    })
    .filter((item) => item.medication.length > 0)
    .slice(0, 30);
}

/** Receita padrão do procedimento, plano ou pacote. O número da notificação e a justificativa são de cada paciente: não ficam no modelo. */
export const receitaPadraoDe = (linha) => safeJsonParse(linha.receita_json, []);
export const receitaParaGravar = (raw) =>
  JSON.stringify(sanitizePrescriptionItems(raw).map((item) => ({ ...item, notificationNumber: "", overrideReason: "" })));
