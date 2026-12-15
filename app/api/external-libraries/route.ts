import { NextRequest, NextResponse } from 'next/server'
import { PhysicalExternalLibrariesDB } from '@/lib/physical-library-db'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { TrashService, extractActor } from '@/lib/trash'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireModuleAccess(request, 'library')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (id) {
      const lib = PhysicalExternalLibrariesDB.getById(parseInt(id))
      if (!lib) return NextResponse.json({ error: 'Nije pronađeno.' }, { status: 404 })
      const logs = PhysicalExternalLibrariesDB.getContactLogs(parseInt(id))
      return NextResponse.json({ ...lib, logs })
    }

    const libraries = PhysicalExternalLibrariesDB.getAll()
    return NextResponse.json({ libraries })
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = requireModuleAccess(request, 'library', { requireEdit: true })
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  try {
    const body = await request.json()
    const { action, id, ...data } = body

    if (action === 'add') {
      const newId = PhysicalExternalLibrariesDB.insert(data)
      return NextResponse.json({ success: true, id: newId })
    }
    if (action === 'update') {
      PhysicalExternalLibrariesDB.update(Number(id), data)
      return NextResponse.json({ success: true })
    }
    if (action === 'delete') {
      const actor = extractActor(request, body)
      TrashService.trashExternalLibrary(Number(id), actor)
      return NextResponse.json({ success: true })
    }
    if (action === 'addLog') {
      const logId = PhysicalExternalLibrariesDB.insertContactLog({ ...data, library_id: Number(id) })
      return NextResponse.json({ success: true, id: logId })
    }
    if (action === 'deleteLog') {
      const actor = extractActor(request, body)
      TrashService.trashLibraryContactLog(Number(data.logId), actor)
      return NextResponse.json({ success: true })
    }

    return NextResponse.json({ error: 'Nepoznata akcija.' }, { status: 400 })
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
