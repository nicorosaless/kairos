import { test, expect } from '@playwright/test'
import { basal, draft, example, followUp, gaps, priorFor, STUDY, template } from '../src/visitModel'
import type { Catalog, Snapshot } from '../src/types'

test('El SoA genera només els procediments de cada visita, inclosos els opcionals programats', async ({
  request,
}) => {
  const catalog: Catalog = await (await request.get('/api/catalog')).json()
  const state: Snapshot = await (await request.get('/api/state')).json()
  const slots = state.agenda.slots.filter((s) => s.study === STUDY)
  const patients = new Set(slots.map((s) => s.pid))
  const ids: string[] = []
  for (const pid of patients)
    for (const { visit_id: visit } of catalog.visits) {
      const plan = template(catalog, slots, { pid, visit })
      expect(plan.length).toBeGreaterThan(0)
      for (const item of plan) {
        expect(item.slot).toBeDefined()
        expect(item.conditional).toBe(item.code === 'A07')
        ids.push(item.slot!.id)
      }
    }
  expect(ids.sort()).toEqual(slots.map((s) => s.id).sort())
  expect(new Set(ids).size).toBe(slots.length)
})

test('Els camps condicionals bloquegen la validació i el resum exclou dades descartades', async ({
  request,
}) => {
  const catalog: Catalog = await (await request.get('/api/catalog')).json()
  const state: Snapshot = await (await request.get('/api/state')).json()
  const items = template(catalog, state.agenda.slots, basal)
  const prior = priorFor(catalog, {}, basal)
  const f = example(items, prior)
  expect(gaps(f, prior, items, basal.visit)).toEqual([])
  expect(followUp(f, items).map((t) => t.code)).toEqual(['A03'])
  f.status.A03 = 'missed'
  f.vitals = 'No incloure'
  f.situation = 'Amb canvis'
  f.medication = 'canvi'
  f.notes.Infermeria = ''
  f.score = ''
  expect(gaps(f, prior, items, basal.visit)).toHaveLength(4)
  f.reason.A03 = 'Cal tornar a citar'
  f.newMedication = 'Medicament de prova'
  f.notes.Neurologia = 'Canvi simulat'
  f.score = '0'
  expect(gaps(f, prior, items, basal.visit)).toEqual([])
  const note = draft(basal, items, prior, f)
  expect(note).toContain('Cal tornar a citar')
  expect(note).not.toContain('No incloure')
  expect(note).not.toContain('Resultat pendent')
  expect(followUp(f, items)).toHaveLength(1)
})

test('E12 · una visita validada alimenta coordinació i la plantilla següent sense moure cites', async ({
  page,
  request,
}) => {
  const before = await (await request.get('/api/state')).json()
  const catalog: Catalog = await (await request.get('/api/catalog')).json()
  test.skip(!catalog.screeningP001?.length, 'Falta el registre clínic sintètic opcional del repte')
  const posted: string[] = []
  page.on('request', (req) => {
    if (req.method() !== 'GET') posted.push(req.url())
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/#visites')
  await expect(page.getByText(/AE01 · Cefalea simulada/).first()).toBeVisible()
  await expect(page.getByText(/AE02 ·/).first()).toBeHidden()
  await button('Simula E12').click()
  await button('Revisa l’esborrany').click()
  const note = page.getByLabel('Esborrany del curs clínic', { exact: true })
  await expect(note).toHaveValue(/AE01/)
  await expect(note).not.toHaveValue(/AE02/)
  await expect(button('Valida la visita')).toBeDisabled()
  await note.fill((await note.inputValue()) + '\nRevisió de prova.')
  await page.getByRole('checkbox', { name: /He revisat/ }).check()
  await button('Valida la visita').click()
  await expect(page.getByText('Resultat pendent', { exact: true }).first()).toBeVisible()
  await button('Obre Setmana 4').click()
  await expect(page.getByText(/AE01 · Cefalea simulada/).first()).toBeVisible()
  await expect(page.getByText(/AE02 ·/).first()).toBeHidden()
  await expect(page.getByText(/Puntuació sintètica 24/).first()).toBeVisible()
  await expect(button('Neuropsicologia')).toHaveCount(0)
  await page.reload()
  await button('Historial').click()
  await expect(page.getByText('Visites validades')).toBeVisible()
  expect(posted).toEqual([])
  expect(await (await request.get('/api/state')).json()).toEqual(before)
})

test('Un esdeveniment tancat queda a l’historial i una dada corregida substitueix la de prova', async ({
  page,
  request,
}) => {
  const catalog: Catalog = await (await request.get('/api/catalog')).json()
  test.skip(!catalog.screeningP001?.length, 'Falta el registre clínic sintètic opcional del repte')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/#visites')
  await button('Simula E12').click()
  await page.getByLabel('Estat de AE01').selectOption('closed')
  await page.getByLabel(/Medicació concomitant/).selectOption('canvi')
  await page.getByLabel(/Medicació fictícia actualitzada/).fill('Medicament fictici B')
  await button('Infermeria').click()
  await page.getByLabel('Resultat de Constants i extracció').selectOption('received')
  await button('Revisa l’esborrany').click()
  const note = page.getByLabel('Esborrany del curs clínic', { exact: true })
  await expect(note).toHaveValue(/AE01.*Tancat/)
  await expect(note).toHaveValue(/Resultat rebut/)
  await expect(note).not.toHaveValue(/Resultat pendent|Falta rebre|AE02|Medicament fictici A/)
  await page.getByRole('checkbox', { name: /He revisat/ }).check()
  await button('Valida la visita').click()
  await expect(button('Marca el resultat com a rebut')).toHaveCount(0)
  await button('Obre Setmana 4').click()
  await expect(page.getByText('Medicament fictici B', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Estat de AE01')).toHaveCount(0)
  await page.getByText('Historial d’esdeveniments tancats (2)').click()
  await expect(page.getByText(/AE01 · .*Tancat/)).toBeVisible()
  await expect(page.getByText(/AE02 · .*Tancat/)).toBeVisible()
})
