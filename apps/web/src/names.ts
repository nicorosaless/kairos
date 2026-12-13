// Fictitious names for the synthetic participants, so the demo reads like real families.
const NAMES: Record<string, string> = {
  'NEURO-RUTA-02:P001': 'Montserrat Vidal',
  'NEURO-RUTA-02:P002': 'Josep Ferrer',
  'NEURO-RUTA-02:P003': 'Núria Soler',
  'NEURO-RUTA-02:P004': 'Jordi Puig',
  'NEURO-RUTA-02:P005': 'Carme Roca',
  'NEURO-RUTA-02:P006': 'Antoni Serra',
  'NEURO-RUTA-02:P007': 'Teresa Font',
  'NEURO-RUTA-02:P008': 'Joan Casals',
  'NEURO-RUTA-02:P009': 'Rosa Martí',
  'NEURO-RUTA-02:P010': 'Pere Vila',
  'IMAGEN-PILOTO:P001': 'Dolors Pujol',
  'IMAGEN-PILOTO:P002': 'Ramon Bosch',
  'IMAGEN-PILOTO:P003': 'Mercè Riera',
  'IMAGEN-PILOTO:P004': 'Lluís Camps',
  'IMAGEN-PILOTO:P005': 'Anna Grau',
}
export const nameOf = (s: { study: string; pid: string }) => NAMES[`${s.study}:${s.pid}`] ?? s.pid
