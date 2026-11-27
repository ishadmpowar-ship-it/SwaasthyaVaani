import React, { useState } from 'react';
import { Package, AlertTriangle, PlusCircle, MinusCircle, CheckCircle2 } from 'lucide-react';
import { DrugKitItem, UiLanguage } from '../types';

interface DrugKitTrackerProps {
  lang: UiLanguage;
  items: DrugKitItem[];
  onAdjustStock: (item: DrugKitItem, delta: number, mode: 'restock' | 'distribute') => Promise<void>;
}

export const DrugKitTracker: React.FC<DrugKitTrackerProps> = ({ items, onAdjustStock }) => {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [actionMode, setActionMode] = useState<'restock' | 'distribute'>('distribute');
  const [qtyInput, setQtyInput] = useState<string>('10');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const lowStockCount = items.filter((i) => i.remainingQty <= i.lowStockThreshold).length;
  const totalDistributed = items.reduce((sum, i) => sum + i.distributedQty, 0);

  const handleSubmitAdjustment = async (item: DrugKitItem) => {
    const qty = Number(qtyInput);
    if (!Number.isFinite(qty) || qty <= 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      await onAdjustStock(item, qty, actionMode);
      setFeedback(
        actionMode === 'restock'
          ? `Added ${qty} ${item.unit} to ${item.itemName}.`
          : `Recorded ${qty} ${item.unit} distributed from ${item.itemName}.`
      );
      setActiveId(null);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Stock update failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">ASHA Drug-Kit Stock</h1>
          <p className="text-sm text-slate-600 mt-1">
            Tracks distributed and remaining essential supplies. Automatically updates when supplies are logged during home visits.
          </p>
        </div>
        <div className="flex items-center gap-6 text-sm">
          <div>
            <p className="text-xs text-slate-500">Total Distributed</p>
            <p className="font-mono-num text-xl font-bold text-slate-900">{totalDistributed}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Low Stock Alerts</p>
            <p className={`font-mono-num text-xl font-bold ${lowStockCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
              {lowStockCount}
            </p>
          </div>
        </div>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-teal-50 border border-teal-200 text-sm text-teal-900">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-teal-700" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-3.5 px-4">Supply Item</th>
                <th className="py-3.5 px-4 text-right">Opening</th>
                <th className="py-3.5 px-4 text-right">Distributed</th>
                <th className="py-3.5 px-4 text-right">Remaining</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {items.map((item) => {
                const isLow = item.remainingQty <= item.lowStockThreshold;
                const isEditing = activeId === item.id;
                return (
                  <React.Fragment key={item.id}>
                    <tr className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <Package className="w-4 h-4 text-slate-400 shrink-0" />
                          <div>
                            <p className="font-semibold text-slate-900">{item.itemName}</p>
                            <p className="text-xs text-slate-500">
                              Unit: {item.unit} · Reorder threshold: <span className="font-mono-num">{item.lowStockThreshold}</span>
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num text-slate-600">
                        {item.openingStock}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num text-slate-700">
                        {item.distributedQty}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num font-bold text-slate-900">
                        {item.remainingQty}
                      </td>
                      <td className="py-3.5 px-4">
                        {isLow ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                            Low Stock
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-emerald-700">Adequate</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveId(isEditing && actionMode === 'distribute' ? null : item.id);
                              setActionMode('distribute');
                              setQtyInput('10');
                            }}
                            className="min-h-[36px] px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <MinusCircle className="w-3.5 h-3.5" />
                            Issue
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveId(isEditing && actionMode === 'restock' ? null : item.id);
                              setActionMode('restock');
                              setQtyInput('50');
                            }}
                            className="min-h-[36px] px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <PlusCircle className="w-3.5 h-3.5" />
                            Restock
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isEditing && (
                      <tr className="bg-slate-50">
                        <td colSpan={6} className="px-4 py-3">
                          <div className="flex flex-wrap items-center justify-end gap-3">
                            <span className="text-xs font-semibold text-slate-700">
                              {actionMode === 'restock'
                                ? `Add restock (${item.unit}):`
                                : `Log distributed (${item.unit}):`}
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={5000}
                              value={qtyInput}
                              onChange={(e) => setQtyInput(e.target.value)}
                              className="w-24 min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm font-mono-num"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleSubmitAdjustment(item)}
                              className="min-h-[40px] px-4 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                            >
                              {busy ? 'Updating...' : 'Save'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveId(null)}
                              className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
