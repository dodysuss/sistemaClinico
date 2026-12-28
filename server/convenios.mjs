/** Convênio padrão do paciente: contrato ativo e dentro da vigência no dia, ou null. */
export function contratoPadraoDoPaciente(db, clinicId, patientId, day) {
  if (!patientId) return null;
  const p = db.prepare("SELECT contract_id FROM patients WHERE id = ? AND clinic_id = ?").get(patientId, clinicId);
  if (!p?.contract_id) return null;
  const c = db.prepare("SELECT id, starts_on, ends_on FROM contracts WHERE id = ? AND clinic_id = ? AND kind = 'convenio' AND status = 'ativo'").get(p.contract_id, clinicId);
  if (!c) return null;
  if (day && ((c.starts_on && day < c.starts_on) || (c.ends_on && day > c.ends_on))) return null;
  return c.id;
}
