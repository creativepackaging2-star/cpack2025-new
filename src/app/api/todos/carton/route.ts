import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
    ALL_CARTON_TASK_KEYS,
    CARTON_SECTION_META,
    CartonOrderProductRelation,
    CartonOrderRecord,
    CartonSectionKey,
    CartonStepMeta,
    CartonStepRow,
    CompletedCartonTaskHistoryItem,
    computeOrderChecklistSummary,
    evaluateCartonCapabilities,
    extractStepVendor,
    getApplicableCartonSectionKeys,
    HydratedCartonOrder,
    isCartonOrder,
    isOpenOrderStatus,
    isTerminalCartonStep,
    resolveProcessDisplayStatus,
} from '@/utils/cartonTodoWorkflow';

export const dynamic = 'force-dynamic';

function getServerSupabase() {
    return createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );
}

function getErrorMessage(err: unknown, fallback: string): string {
    if (err instanceof Error && err.message) return err.message;
    if (typeof err === 'object' && err && 'message' in err) {
        return String((err as { message: unknown }).message);
    }
    return fallback;
}

interface RawOrderTodoRow {
    id: number;
    order_id: number;
    task_key: string;
    label: string;
    done: boolean;
    skipped: boolean;
    parent_key: string | null;
    sort_order: number;
    meta: CartonStepMeta | null;
    updated_at?: string;
}

const ORDER_SELECT_FIELDS = [
    'id',
    'order_id',
    'product_id',
    'product_name',
    'customer_name',
    'category_name',
    'status',
    'progress',
    'quantity',
    'paper_required',
    'paper_order_qty',
    'paper_order_size',
    'total_print_qty',
    'print_size',
    'ups',
    'paper_ups',
    'printer_name',
    'paperwala_name',
    'plate_no',
    'ink',
    'coating',
    'special_effects',
    'pasting_type',
    'construction_type',
    'specification',
    'specs',
    'remarks',
    'artwork_pdf',
    'order_date',
    'delivery_date',
].join(', ');

const CARTON_KEY_SET = new Set<string>(ALL_CARTON_TASK_KEYS);

export async function GET() {
    try {
        const supabase = getServerSupabase();

        const [
            ordersRes,
            doneCartonTodoRes,
            fxRes,
            specsRes,
            consRes,
            printersRes,
            vendorsRes,
            txRes,
        ] = await Promise.all([
            supabase
                .from('orders')
                .select(ORDER_SELECT_FIELDS)
                .not('status', 'in', '(Complete,complete,Delivered,delivered,Cancelled,cancelled)')
                .order('id', { ascending: false }),
            supabase
                .from('order_todos')
                .select('*')
                .like('task_key', 'carton_%')
                .eq('done', true)
                .order('updated_at', { ascending: false })
                .limit(500),
            supabase.from('special_effects').select('id, name'),
            supabase.from('specifications').select('id, name'),
            supabase.from('constructions').select('id, name'),
            supabase.from('printers').select('id, name').order('name'),
            supabase.from('paperwala').select('id, name').order('name'),
            supabase
                .from('paper_transactions')
                .select('tx_type, reference, notes')
                .order('created_at', { ascending: false })
                .limit(300),
        ]);

        if (ordersRes.error) throw ordersRes.error;

        const rawOpenOrders = (ordersRes.data || []) as unknown as CartonOrderRecord[];
        const historicalDoneRows = (doneCartonTodoRes.data || []) as RawOrderTodoRow[];

        // Fetch historical closed orders referenced by DONE tasks so completed history persists permanently
        const openOrderIdSet = new Set(rawOpenOrders.map((o) => o.id));
        const closedHistoryOrderIds = Array.from(
            new Set(historicalDoneRows.map((r) => r.order_id).filter((id) => !openOrderIdSet.has(id)))
        );

        let closedHistoryOrders: CartonOrderRecord[] = [];
        if (closedHistoryOrderIds.length > 0) {
            const { data: histOrds } = await supabase
                .from('orders')
                .select(ORDER_SELECT_FIELDS)
                .in('id', closedHistoryOrderIds);
            closedHistoryOrders = (histOrds || []) as unknown as CartonOrderRecord[];
        }

        const allCombinedOrders = [...rawOpenOrders, ...closedHistoryOrders];
        const productIds = Array.from(
            new Set(allCombinedOrders.map((o) => o.product_id).filter((v): v is string => Boolean(v)))
        );

        let productMap = new Map<string, CartonOrderProductRelation>();
        if (productIds.length > 0) {
            const { data: prods, error: prodErr } = await supabase
                .from('products')
                .select(
                    'id, product_name, category_id, specification_id, construction_id, pasting_id, special_effects, coating, ink, plate_no, dimension, artwork_pdf, specs'
                )
                .in('id', productIds);
            if (prodErr) throw prodErr;
            productMap = new Map((prods || []).map((p) => [p.id, p]));
        }

        const hydrateOrder = (o: CartonOrderRecord): CartonOrderRecord => ({
            ...o,
            products: o.product_id ? productMap.get(o.product_id) || null : null,
        });

        const openCartonOrders: CartonOrderRecord[] = rawOpenOrders
            .map(hydrateOrder)
            .filter((o) => isOpenOrderStatus(o.status) && isCartonOrder(o));

        const orderByIdMap = new Map<number, CartonOrderRecord>();
        allCombinedOrders.map(hydrateOrder).forEach((o) => {
            if (isCartonOrder(o)) orderByIdMap.set(o.id, o);
        });

        const specialEffectsMap: Record<number | string, string> = {};
        (fxRes.data || []).forEach((f) => {
            specialEffectsMap[f.id] = f.name;
            specialEffectsMap[String(f.id)] = f.name;
        });

        const specNameLookup: Record<number | string, string> = {};
        (specsRes.data || []).forEach((s) => {
            specNameLookup[s.id] = s.name;
        });

        const consNameLookup: Record<number | string, string> = {};
        (consRes.data || []).forEach((c) => {
            consNameLookup[c.id] = c.name;
        });

        const printerSet = new Set<string>();
        const vendorSet = new Set<string>();
        const warehouseSet = new Set<string>(['Stock']);

        (printersRes.data || []).forEach((p) => {
            if (p.name?.trim()) {
                const n = p.name.trim();
                printerSet.add(n);
                warehouseSet.add(n);
            }
        });
        (vendorsRes.data || []).forEach((v) => {
            if (v.name?.trim()) vendorSet.add(v.name.trim());
        });
        (txRes.data || []).forEach((tx) => {
            if (tx.tx_type === 'META') {
                try {
                    const parsed = JSON.parse(tx.notes || '{}') as { name?: string };
                    const cleanName = String(parsed.name || '').trim();
                    if (!cleanName) return;
                    if (tx.reference === 'CUSTOM_PRINTER') {
                        printerSet.add(cleanName);
                        warehouseSet.add(cleanName);
                    } else if (tx.reference === 'CUSTOM_VENDOR') {
                        vendorSet.add(cleanName);
                    }
                } catch {
                    // ignore malformed notes
                }
            } else if (tx.notes) {
                const match = String(tx.notes).match(/Warehouse:\s*([^|(\n]+)/i);
                if (match && match[1]?.trim()) {
                    warehouseSet.add(match[1].trim());
                }
            }
        });
        openCartonOrders.forEach((o) => {
            if (o.printer_name?.trim()) {
                const n = o.printer_name.trim();
                printerSet.add(n);
                warehouseSet.add(n);
            }
            if (o.paperwala_name?.trim()) {
                vendorSet.add(o.paperwala_name.trim());
            }
        });

        const cartonOrderIds = openCartonOrders.map((o) => o.id);
        let existingTodoRows: RawOrderTodoRow[] = [];
        if (cartonOrderIds.length > 0) {
            const { data: rows, error: todoErr } = await supabase
                .from('order_todos')
                .select('*')
                .in('order_id', cartonOrderIds)
                .order('sort_order', { ascending: true });
            if (todoErr) throw todoErr;
            existingTodoRows = (rows || []) as RawOrderTodoRow[];
        }

        const rowsByOrder = new Map<number, RawOrderTodoRow[]>();
        existingTodoRows.forEach((r) => {
            const list = rowsByOrder.get(r.order_id) || [];
            list.push(r);
            rowsByOrder.set(r.order_id, list);
        });

        const legacyIdsToDelete: number[] = [];
        const rowsToInsert: Omit<RawOrderTodoRow, 'id'>[] = [];
        const rowsToToggleSkip: { id: number; skipped: boolean }[] = [];

        const orderCapabilities = new Map<number, ReturnType<typeof evaluateCartonCapabilities>>();
        const orderApplicableKeys = new Map<number, CartonSectionKey[]>();

        for (const ord of openCartonOrders) {
            const caps = evaluateCartonCapabilities(
                ord,
                specialEffectsMap,
                specNameLookup,
                consNameLookup
            );
            const applicableKeys = getApplicableCartonSectionKeys(caps);
            const applicableSet = new Set<CartonSectionKey>(applicableKeys);

            orderCapabilities.set(ord.id, caps);
            orderApplicableKeys.set(ord.id, applicableKeys);

            const orderRows = rowsByOrder.get(ord.id) || [];
            const cartonRows = orderRows.filter((r) => CARTON_KEY_SET.has(r.task_key));
            const legacyRows = orderRows.filter((r) => !CARTON_KEY_SET.has(r.task_key));

            if (legacyRows.length > 0) {
                legacyRows.forEach((lr) => legacyIdsToDelete.push(lr.id));
            }

            const existingByKey = new Map<string, RawOrderTodoRow>();
            cartonRows.forEach((cr) => existingByKey.set(cr.task_key, cr));

            for (const key of applicableKeys) {
                const existing = existingByKey.get(key);
                const def = CARTON_SECTION_META[key];
                if (!existing) {
                    const initialStatus =
                        key === 'carton_paper'
                            ? 'TO BE ORDERED'
                            : key === 'carton_special_ink'
                            ? 'TO BE ORDERED'
                            : key === 'carton_plate'
                            ? 'PLATE NOT AVAILABLE'
                            : key === 'carton_foiling' || key === 'carton_embossing'
                            ? 'BLOCK NOT AVAILABLE'
                            : key === 'carton_punch'
                            ? 'DIE NOT AVAILABLE'
                            : 'PENDING';

                    rowsToInsert.push({
                        order_id: ord.id,
                        task_key: key,
                        label: `${def.code}. ${def.title}`,
                        done: false,
                        skipped: false,
                        parent_key: null,
                        sort_order: def.sortOrder,
                        meta: {
                            status: initialStatus,
                            section: key,
                        },
                    });
                } else if (existing.skipped) {
                    rowsToToggleSkip.push({ id: existing.id, skipped: false });
                }
            }

            for (const existing of cartonRows) {
                if (!applicableSet.has(existing.task_key as CartonSectionKey) && !existing.skipped) {
                    rowsToToggleSkip.push({ id: existing.id, skipped: true });
                }
            }
        }

        if (legacyIdsToDelete.length > 0) {
            for (let i = 0; i < legacyIdsToDelete.length; i += 100) {
                const chunk = legacyIdsToDelete.slice(i, i + 100);
                await supabase.from('order_todos').delete().in('id', chunk);
            }
        }

        if (rowsToInsert.length > 0) {
            const { data: inserted, error: insErr } = await supabase
                .from('order_todos')
                .insert(rowsToInsert)
                .select('*');
            if (insErr) throw insErr;
            ((inserted || []) as RawOrderTodoRow[]).forEach((row) => {
                const list = (rowsByOrder.get(row.order_id) || []).filter((r) =>
                    CARTON_KEY_SET.has(r.task_key)
                );
                list.push(row);
                rowsByOrder.set(row.order_id, list);
            });
        }

        for (const toggle of rowsToToggleSkip) {
            await supabase
                .from('order_todos')
                .update({ skipped: toggle.skipped, updated_at: new Date().toISOString() })
                .eq('id', toggle.id);
        }

        const toggleMap = new Map(rowsToToggleSkip.map((t) => [t.id, t.skipped]));

        const hydratedOrders: HydratedCartonOrder[] = openCartonOrders.map((ord) => {
            const caps = orderCapabilities.get(ord.id)!;
            const applicableKeys = orderApplicableKeys.get(ord.id)!;
            const applicableSet = new Set<string>(applicableKeys);

            const rawOrderRows = (rowsByOrder.get(ord.id) || []).filter((r) =>
                CARTON_KEY_SET.has(r.task_key)
            );

            const normalizedSteps: CartonStepRow[] = rawOrderRows
                .map((r) => ({
                    ...r,
                    task_key: r.task_key as CartonSectionKey,
                    meta: (r.meta || {}) as CartonStepMeta,
                    skipped: toggleMap.has(r.id) ? Boolean(toggleMap.get(r.id)) : Boolean(r.skipped),
                }))
                .filter((r) => applicableSet.has(r.task_key) && !r.skipped)
                .sort(
                    (a, b) =>
                        (CARTON_SECTION_META[a.task_key]?.sortOrder || a.sort_order) -
                        (CARTON_SECTION_META[b.task_key]?.sortOrder || b.sort_order)
                );

            return {
                order: ord,
                capabilities: caps,
                steps: normalizedSteps,
                summary: computeOrderChecklistSummary(normalizedSteps),
            };
        });

        // Build DONE history across both active open Carton orders AND historical closed Carton orders
        const doneStepById = new Map<number, CartonStepRow>();
        hydratedOrders.forEach((h) => {
            h.steps.forEach((s) => {
                if (isTerminalCartonStep(s)) doneStepById.set(s.id, s);
            });
        });
        historicalDoneRows.forEach((r) => {
            if (!CARTON_KEY_SET.has(r.task_key) || r.skipped) return;
            const ord = orderByIdMap.get(r.order_id);
            if (!ord) return;
            if (!doneStepById.has(r.id)) {
                doneStepById.set(r.id, {
                    ...r,
                    task_key: r.task_key as CartonSectionKey,
                    meta: (r.meta || {}) as CartonStepMeta,
                });
            }
        });

        const completedHistory: CompletedCartonTaskHistoryItem[] = Array.from(doneStepById.values())
            .map((step) => {
                const ord = orderByIdMap.get(step.order_id);
                if (!ord) return null;
                const def = CARTON_SECTION_META[step.task_key];
                const m = step.meta || {};
                const compDate =
                    m.completedAt ||
                    m.receivedAt ||
                    m.transfer?.completedAt ||
                    m.savedAt ||
                    step.updated_at ||
                    '';
                return {
                    step,
                    order: ord,
                    processLabel: def?.title || step.label,
                    completionStatus: resolveProcessDisplayStatus(step),
                    vendor: extractStepVendor(step, ord),
                    completionDate: compDate,
                };
            })
            .filter((x): x is CompletedCartonTaskHistoryItem => Boolean(x))
            .sort((a, b) => (b.completionDate || '').localeCompare(a.completionDate || ''));

        return NextResponse.json({
            orders: hydratedOrders,
            completedHistory,
            lookups: {
                printers: Array.from(printerSet).sort((a, b) => a.localeCompare(b)),
                paperVendors: Array.from(vendorSet).sort((a, b) => a.localeCompare(b)),
                warehouses: Array.from(warehouseSet).sort((a, b) => a.localeCompare(b)),
                specialEffects: specialEffectsMap,
            },
        });
    } catch (err: unknown) {
        console.error('Error in GET /api/todos/carton:', err);
        return NextResponse.json(
            { error: getErrorMessage(err, 'Failed to load Carton workflow checklists') },
            { status: 500 }
        );
    }
}

export async function PATCH(req: NextRequest) {
    try {
        const supabase = getServerSupabase();
        const body = (await req.json()) as {
            todoId?: number;
            orderId?: number;
            taskKey?: CartonSectionKey;
            patchMeta?: CartonStepMeta;
            replaceMeta?: CartonStepMeta;
            done?: boolean;
            skipped?: boolean;
            label?: string;
        };

        const {
            todoId,
            orderId,
            taskKey,
            patchMeta,
            replaceMeta,
            done,
            skipped,
            label,
        } = body;

        if (!todoId && (!orderId || !taskKey)) {
            return NextResponse.json(
                { error: 'Either todoId or both orderId and taskKey are required' },
                { status: 400 }
            );
        }

        let existingQuery = supabase.from('order_todos').select('*');
        if (todoId) {
            existingQuery = existingQuery.eq('id', todoId);
        } else {
            existingQuery = existingQuery.eq('order_id', orderId!).eq('task_key', taskKey!);
        }

        const { data: existingRows, error: findErr } = await existingQuery.limit(1);
        if (findErr) throw findErr;

        let targetRow = (existingRows?.[0] || null) as RawOrderTodoRow | null;
        if (!targetRow && orderId && taskKey && CARTON_KEY_SET.has(taskKey)) {
            const def = CARTON_SECTION_META[taskKey];
            const { data: created, error: createErr } = await supabase
                .from('order_todos')
                .insert({
                    order_id: orderId,
                    task_key: taskKey,
                    label: `${def.code}. ${def.title}`,
                    done: false,
                    skipped: false,
                    parent_key: null,
                    sort_order: def.sortOrder,
                    meta: { status: 'PENDING', section: taskKey },
                })
                .select('*')
                .single();
            if (createErr) throw createErr;
            targetRow = created as RawOrderTodoRow;
        }

        if (!targetRow) {
            return NextResponse.json({ error: 'Checklist item not found' }, { status: 404 });
        }

        const nextMeta: CartonStepMeta = replaceMeta
            ? { ...replaceMeta, section: targetRow.task_key as CartonSectionKey }
            : {
                  ...(targetRow.meta || {}),
                  ...(patchMeta || {}),
                  section: targetRow.task_key as CartonSectionKey,
              };

        const nextDone =
            typeof done === 'boolean'
                ? done
                : isTerminalCartonStep({
                      done: false,
                      task_key: targetRow.task_key as CartonSectionKey,
                      meta: nextMeta,
                  });

        const updatePayload: Record<string, unknown> = {
            meta: nextMeta,
            done: nextDone,
            updated_at: new Date().toISOString(),
        };
        if (typeof skipped === 'boolean') updatePayload.skipped = skipped;
        if (typeof label === 'string') updatePayload.label = label;

        const { data: updated, error: updateErr } = await supabase
            .from('order_todos')
            .update(updatePayload)
            .eq('id', targetRow.id)
            .select('*')
            .single();

        if (updateErr) throw updateErr;

        return NextResponse.json({ step: updated });
    } catch (err: unknown) {
        console.error('Error in PATCH /api/todos/carton:', err);
        return NextResponse.json(
            { error: getErrorMessage(err, 'Failed to update checklist item') },
            { status: 500 }
        );
    }
}

export async function POST(req: NextRequest) {
    try {
        const supabase = getServerSupabase();
        const formData = await req.formData();
        const file = formData.get('file') as File | null;
        const orderId = String(formData.get('orderId') || '').trim();
        const sectionKey = String(formData.get('sectionKey') || '').trim();

        if (!file || file.size === 0) {
            return NextResponse.json({ error: 'A non-empty file is required' }, { status: 400 });
        }
        if (file.size > 25 * 1024 * 1024) {
            return NextResponse.json({ error: 'File size exceeds 25 MB limit' }, { status: 400 });
        }
        if (!orderId || !sectionKey) {
            return NextResponse.json({ error: 'orderId and sectionKey are required' }, { status: 400 });
        }

        const safeOrder = orderId.replace(/[^a-zA-Z0-9_-]/g, '');
        const safeSection = sectionKey.replace(/[^a-zA-Z0-9_-]/g, '');
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const storagePath = `carton-todos/${safeOrder}/${safeSection}/${Date.now()}-${safeName}`;

        const arrayBuffer = await file.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        const { error: uploadErr } = await supabase.storage
            .from('product-files')
            .upload(storagePath, buffer, {
                contentType: file.type || 'application/octet-stream',
                cacheControl: '3600',
                upsert: true,
            });

        if (uploadErr) throw uploadErr;

        const { data: pub } = supabase.storage.from('product-files').getPublicUrl(storagePath);

        return NextResponse.json({
            attachment: {
                url: `${pub.publicUrl}?v=${Date.now()}`,
                fileName: file.name,
                uploadedAt: new Date().toISOString(),
            },
        });
    } catch (err: unknown) {
        console.error('Error in POST /api/todos/carton:', err);
        return NextResponse.json(
            { error: getErrorMessage(err, 'Failed to upload attachment') },
            { status: 500 }
        );
    }
}
