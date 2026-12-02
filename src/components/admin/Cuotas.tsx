import { useState, useEffect, useRef } from 'react';
import { collection, query, getDocs, updateDoc, doc, where, serverTimestamp, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { Filter, Upload, Plus, Download, XCircle, Trash2, List } from 'lucide-react';
import * as XLSX from 'xlsx';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export default function Cuotas() {
  const [alumnas, setAlumnas] = useState<any[]>([]);
  const [grupos, setGrupos] = useState<any[]>([]);
  const [cuotas, setCuotas] = useState<Record<string, any[]>>({}); // Record<alumnaId, Cuota[]>
  const [matriculas, setMatriculas] = useState<any[]>([]);
  const [seguros, setSeguros] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Modal states
  const [selectedCuota, setSelectedCuota] = useState<any>(null);
  const [monto, setMonto] = useState('');
  const [fechaPago, setFechaPago] = useState('');
  const [metodo, setMetodo] = useState('efectivo');
  const [notas, setNotas] = useState('');

  // Global Cobrar states
  const [isCobrarOpen, setIsCobrarOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [cobrarForm, setCobrarForm] = useState({
    alumna_id: '',
    monto: '',
    fecha: new Date().toISOString().split('T')[0],
    metodo: 'transferencia',
    mes_target: (new Date().getMonth() + 1).toString()
  });

  const [searchTermGlobal, setSearchTermGlobal] = useState('');
  const [selectedHistoryAlumna, setSelectedHistoryAlumna] = useState<any>(null);
  const [isDeudorasOpen, setIsDeudorasOpen] = useState(false);
  const [deudorasMesFiltro, setDeudorasMesFiltro] = useState<number | 'todos'>('todos');
  const [deudorasSearch, setDeudorasSearch] = useState('');

  const [isListadoCuotasOpen, setIsListadoCuotasOpen] = useState(false);
  const [listadoMesFiltro, setListadoMesFiltro] = useState<number | 'todos'>('todos');
  const [listadoSearch, setListadoSearch] = useState('');

  const today = new Date();

  const getDeudoras = () => {
    const currentMonth = today.getMonth() + 1; 
    const isCurrentYear = yearFil === today.getFullYear();
    const isPastYear = yearFil < today.getFullYear();
    
    let maxMonth;
    if (isPastYear) {
      maxMonth = 12;
    } else if (isCurrentYear) {
      if (today.getDate() > 15) {
        maxMonth = currentMonth;
      } else {
        maxMonth = currentMonth - 1;
      }
    } else {
      maxMonth = 0;
    }

    const deudoras: any[] = [];

    alumnas.filter(a => a.estado !== 'inactiva').forEach(alu => {
      const aluCuotas = cuotas[alu.id] || [];
      const mesesAdeudados: string[] = [];
      let deudaTotal = 0;

      if (deudorasMesFiltro !== 'todos') {
        const c = aluCuotas.find(x => x.mes === deudorasMesFiltro);
        if (!c || c.estado !== 'pagado') {
          mesesAdeudados.push(MESES[deudorasMesFiltro - 1]);
          if (c && c.monto) deudaTotal += Number(c.monto);
        }
      } else {
        // Empezamos desde Junio (mes 6) según lo solicitado, ignorando Mayo
        for (let i = 6; i <= maxMonth; i++) {
          const c = aluCuotas.find(x => x.mes === i);
          if (!c || c.estado !== 'pagado') {
            mesesAdeudados.push(MESES[i - 1]);
            if (c && c.monto) deudaTotal += Number(c.monto);
          }
        }
      }

      if (mesesAdeudados.length > 0) {
        if (deudorasSearch && !alu.nombre_completo.toLowerCase().includes(deudorasSearch.toLowerCase())) {
          return; // Skip if search doesn't match
        }
        deudoras.push({
          nombre: alu.nombre_completo,
          meses: mesesAdeudados,
          cantidadMeses: mesesAdeudados.length,
          deudaTotal
        });
      }
    });

    return deudoras.sort((a, b) => b.cantidadMeses - a.cantidadMeses || a.nombre.localeCompare(b.nombre));
  };
  const [yearFil, setYearFil] = useState(today.getFullYear());

  const loadData = async () => {
    setLoading(true);
    try {
      // Fetch grupos
      const gSnap = await getDocs(collection(db, 'grupos'));
      const priority: Record<string, number> = { 'jardín': 1, 'iniciación': 2, 'formación': 3, 'desarrollo': 4, 'rendimiento': 5 };
      const getPriority = (name: string) => {
         const lower = name?.toLowerCase() || '';
         for (const key in priority) {
             if (lower.includes(key)) return priority[key];
         }
         return 99;
      };
      
      const gData = gSnap.docs.map(g => ({ id: g.id, ...g.data() }));
      gData.sort((a: any, b: any) => getPriority(a.nombre) - getPriority(b.nombre));
      setGrupos(gData);

      const aSnap = await getDocs(collection(db, 'alumnas'));
      const alus = aSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      setAlumnas(alus);

      const cSnap = await getDocs(query(collection(db, 'cuotas'), where('anio', '==', yearFil)));
      const cuotasMap: Record<string, any[]> = {};
      
      cSnap.forEach(d => {
        const c = { id: d.id, ...d.data() } as any;
        if (!cuotasMap[c.alumna_id]) cuotasMap[c.alumna_id] = [];
        cuotasMap[c.alumna_id].push(c);
      });
      setCuotas(cuotasMap);

      // Fetch matriculas and seguros for the current year
      const yearStart = new Date(yearFil, 0, 1);
      const yearEnd = new Date(yearFil, 11, 31, 23, 59, 59, 999);
      
      const mSnap = await getDocs(collection(db, 'matriculas'));
      const matDocs = mSnap.docs.map(d => d.data()).filter(d => {
        const t = d.fecha?.toDate ? d.fecha.toDate() : new Date(d.fecha);
        return t >= yearStart && t <= yearEnd;
      });
      setMatriculas(matDocs);

      const sSnap = await getDocs(collection(db, 'seguros'));
      const segDocs = sSnap.docs.map(d => d.data()).filter(d => {
        const t = d.fecha?.toDate ? d.fecha.toDate() : new Date(d.fecha);
        return t >= yearStart && t <= yearEnd;
      });
      setSeguros(segDocs);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, [yearFil]);

  const handleDeleteCuota = async (id: string) => {
    if (!window.confirm('¿Estás seguro de que deseas eliminar este registro de pago?')) return;
    try {
      await deleteDoc(doc(db, 'cuotas', id));
      alert('Registro eliminado correctamente');
      loadData();
    } catch (err) {
      console.error(err);
      alert('Error al eliminar registro');
    }
  };

  const handlePagar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCuota) return;
    try {
      const data = {
        estado: 'pagado',
        monto: Number(monto),
        fecha_pago: fechaPago ? new Date(fechaPago) : serverTimestamp(),
        metodo_pago: metodo,
        notas,
        actualizado_el: serverTimestamp()
      };

      if (selectedCuota.isNew) {
        const newRef = doc(collection(db, 'cuotas'));
        await setDoc(newRef, {
          id: newRef.id,
          alumna_id: selectedCuota.alumna_id,
          mes: selectedCuota.mes,
          anio: selectedCuota.anio,
          creado_el: serverTimestamp(),
          ...data
        });
      } else {
        await updateDoc(doc(db, 'cuotas', selectedCuota.id), data);
      }
      
      setSelectedCuota(null);
      loadData();
    } catch (err) {
      console.error(err);
      alert('Error registrando pago');
    }
  };

  const openModal = (cuota: any) => {
    setSelectedCuota(cuota);
    setMonto(cuota.monto || '');
    const d = new Date();
    setFechaPago(d.toISOString().split('T')[0]);
    setMetodo(cuota.metodo_pago || 'efectivo');
    setNotas(cuota.notas || '');
  };

  const handlePagarCobrarGlobal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cobrarForm.alumna_id) return;
    try {
      const mesNum = Number(cobrarForm.mes_target);
      const existing = (cuotas[cobrarForm.alumna_id] || []).find(c => c.mes === mesNum && c.anio === yearFil);
      
      if (existing) {
        await updateDoc(doc(db, 'cuotas', existing.id), {
          estado: 'pagado',
          monto: Number(cobrarForm.monto),
          fecha_pago: new Date(cobrarForm.fecha),
          metodo_pago: cobrarForm.metodo,
          notas: 'Cobrado desde panel',
          actualizado_el: serverTimestamp()
        });
      } else {
        const newRef = doc(collection(db, 'cuotas'));
        await setDoc(newRef, {
          id: newRef.id,
          alumna_id: cobrarForm.alumna_id,
          mes: mesNum,
          anio: yearFil,
          monto: Number(cobrarForm.monto),
          estado: 'pagado',
          fecha_pago: new Date(cobrarForm.fecha),
          metodo_pago: cobrarForm.metodo,
          notas: 'Cobrado desde panel (Nuevo registro)',
          creado_el: serverTimestamp(),
          actualizado_el: serverTimestamp()
        });
      }
      alert('Pago registrado correctamente.');
      setSearchTerm('');
      setCobrarForm({
        alumna_id: '',
        monto: '',
        fecha: new Date().toISOString().split('T')[0],
        metodo: 'transferencia',
        mes_target: (new Date().getMonth() + 1).toString()
      });
      loadData();
    } catch (err) {
      console.error(err);
      alert('Error registrando cobro');
    }
  };

  const handleExportExcel = () => {
    const exportData = alumnas.map(alu => {
      const aluCuotas = cuotas[alu.id] || [];
      const row: any = { Gimnasta: alu.nombre_completo, DNI: alu.dni };
      MESES.forEach((m, idx) => {
        const mesIndex = idx + 1;
        const c = aluCuotas.find(x => x.mes === mesIndex);
        if (c && c.estado === 'pagado') row[m] = `Pagado ($${c.monto})`;
        else if (c && c.estado === 'vencido') row[m] = 'Vencido';
        else if (mesIndex <= 4) row[m] = 'Exento';
        else row[m] = 'Pendiente';
      });
      return row;
    });
    
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Cuotas");
    XLSX.writeFile(wb, `Estado_Cuotas_${yearFil}.xlsx`);
  };

  const formatFechaPago = (fecha: any) => {
    if (!fecha) return '-';
    const d = fecha?.toDate ? fecha.toDate() : new Date(fecha);
    return isNaN(d.getTime()) ? '-' : d.toLocaleDateString('es-AR');
  };

  const getListadoCuotasPagadas = () => {
    const alumnaById = new Map(alumnas.map(a => [a.id, a]));
    const rows: any[] = [];

    Object.entries(cuotas).forEach(([alumnaId, aluCuotas]) => {
      const alu = alumnaById.get(alumnaId);
      const nombre = alu?.nombre_completo || 'Alumna desconocida';
      const dni = alu?.dni || '-';

      if (listadoSearch && !nombre.toLowerCase().includes(listadoSearch.toLowerCase())) {
        return;
      }

      aluCuotas.forEach(c => {
        if (c.estado !== 'pagado') return;
        if (listadoMesFiltro !== 'todos' && c.mes !== listadoMesFiltro) return;

        rows.push({
          id: c.id,
          alumna_id: alumnaId,
          nombre,
          dni,
          mes: c.mes,
          mesNombre: MESES[c.mes - 1] || String(c.mes),
          fechaPago: formatFechaPago(c.fecha_pago),
          metodo: c.metodo_pago || c.metodo || '-',
          monto: Number(c.monto) || 0,
          notas: c.notas || ''
        });
      });
    });

    return rows.sort((a, b) => a.nombre.localeCompare(b.nombre) || a.mes - b.mes);
  };

  const handleExportListadoCuotas = () => {
    const listado = getListadoCuotasPagadas();
    const exportData = listado.map(item => ({
      Gimnasta: item.nombre,
      DNI: item.dni,
      Mes: item.mesNombre,
      Año: yearFil,
      'Fecha de Pago': item.fechaPago,
      'Método de Pago': item.metodo,
      Monto: item.monto,
      Notas: item.notas
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Cuotas Pagadas');
    const mesLabel = listadoMesFiltro === 'todos' ? 'Todos_los_Meses' : MESES[listadoMesFiltro - 1];
    XLSX.writeFile(wb, `Listado_Cuotas_Pagadas_${mesLabel}_${yearFil}.xlsx`);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    try {
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data);
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(firstSheet) as any[];

      const batchPromises = [];
      const monthsKeys = [
        { match: ['ene', 'enero', '1'], mes: 1 },
        { match: ['feb', 'febrero', '2'], mes: 2 },
        { match: ['mar', 'marzo', '3'], mes: 3 },
        { match: ['abr', 'abril', '4'], mes: 4 }
      ];
      
      for (const row of rows) {
        const nombre = row['Nombre Completo'] || row['Nombre'] || row['Alumna'] || row['nombre'];
        const dni = row['DNI'] || row['dni'];
        
        let alu = null;
        if (dni) alu = alumnas.find(a => a.dni == dni);
        if (!alu && nombre) alu = alumnas.find(a => a.nombre_completo.toLowerCase() === String(nombre).toLowerCase());
        
        if (alu) {
          for (const mKey of monthsKeys) {
            const rowKey = Object.keys(row).find(k => mKey.match.some(m => k.toLowerCase().includes(m)));
            if (rowKey) {
              const val = row[rowKey]?.toString().toLowerCase().trim();
              if (val === 'pagado' || val === 'si' || val === 'ok' || val === 'true' || Number(val) > 0) {
                const existing = (cuotas[alu.id] || []).find(c => c.mes === mKey.mes && c.anio === yearFil);
                if (!existing || existing.estado !== 'pagado') {
                  const data = {
                    estado: 'pagado',
                    fecha_pago: new Date(),
                    metodo_pago: 'importacion',
                    notas: 'Importado de Excel/CSV',
                    actualizado_el: serverTimestamp()
                  };
                  if (existing) {
                    batchPromises.push(updateDoc(doc(db, 'cuotas', existing.id), data));
                  } else {
                    const newRef = doc(collection(db, 'cuotas'));
                    batchPromises.push(setDoc(newRef, {
                      id: newRef.id,
                      alumna_id: alu.id,
                      mes: mKey.mes,
                      anio: yearFil,
                      creado_el: serverTimestamp(),
                      ...data
                    }));
                  }
                }
              }
            }
          }
        }
      }
      
      await Promise.all(batchPromises);
      alert(`Importación exitosa. Se procesaron ${batchPromises.length} cuotas.`);
      loadData();
    } catch (err) {
      console.error(err);
      alert('Error en la importación.');
    } finally {
      setLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const currentMonth = today.getMonth() + 1;
  const [verTodo, setVerTodo] = useState(false);
  const is2027Onwards = yearFil >= 2027;

  const visibleMonths = verTodo 
      ? [1,2,3,4,5,6,7,8,9,10,11,12]
      : [currentMonth - 2, currentMonth - 1, currentMonth].filter(x => x >= 1);

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center bg-white p-4 lg:p-6 rounded-xl border border-slate-200 shadow-sm gap-4">
        <h1 className="text-base lg:text-lg font-black uppercase tracking-tight">Estado de Cuotas</h1>
        <div className="flex flex-wrap items-center gap-2 lg:gap-4 w-full lg:w-auto">
          <input type="file" accept=".csv, .xlsx, .xls" className="hidden" ref={fileInputRef} onChange={handleFileUpload} />
          <button 
            onClick={() => fileInputRef.current?.click()}
            className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-slate-100 text-slate-600 px-3 py-2 rounded text-[9px] lg:text-[10px] font-bold uppercase tracking-wide hover:bg-slate-200 transition-colors"
          >
            <Upload className="w-3 h-3" /> <span className="whitespace-nowrap">Importar Ene-Abr</span>
          </button>

          <button 
            onClick={handleExportExcel}
            className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-green-100 text-green-700 px-3 py-2 rounded text-[9px] lg:text-[10px] font-bold uppercase tracking-wide hover:bg-green-200 transition-colors"
          >
            <Download className="w-3 h-3" /> <span className="whitespace-nowrap">Exportar Excel</span>
          </button>
          
          <button 
            onClick={() => setIsDeudorasOpen(true)}
            className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-red-100 text-red-700 px-3 py-2 rounded text-[9px] lg:text-[10px] font-bold uppercase tracking-wide hover:bg-red-200 transition-colors"
          >
            <span className="whitespace-nowrap">Ver Deudoras</span>
          </button>

          <button 
            onClick={() => setIsListadoCuotasOpen(true)}
            className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-emerald-100 text-emerald-700 px-3 py-2 rounded text-[9px] lg:text-[10px] font-bold uppercase tracking-wide hover:bg-emerald-200 transition-colors"
          >
            <List className="w-3 h-3" /> <span className="whitespace-nowrap">Listado Cuotas</span>
          </button>
          
          <button 
            onClick={() => setIsCobrarOpen(true)}
            className="flex-1 lg:flex-none flex items-center justify-center gap-2 bg-purple-600 text-white px-3 py-2 rounded text-[9px] lg:text-[10px] font-bold uppercase tracking-wide hover:bg-purple-700 transition-colors"
          >
            <Plus className="w-3 h-3" /> <span className="whitespace-nowrap">Cobrar</span>
          </button>

          <div className="flex items-center gap-2 w-full lg:w-auto pt-2 lg:pt-0 lg:ml-4 lg:pl-4 lg:border-l border-slate-200">
            <Filter className="w-4 h-4 text-slate-400" />
            <select value={yearFil} onChange={e => setYearFil(Number(e.target.value))} className="flex-1 lg:flex-none bg-slate-100 border border-slate-200 rounded p-2 focus:ring-purple-500 focus:border-purple-500 text-[10px] font-bold uppercase outline-none">
              <option value={2024}>2024</option>
              <option value={2025}>2025</option>
              <option value={2026}>2026</option>
              <option value={2027}>2027</option>
            </select>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="flex items-center gap-3">
             <h3 className="text-[10px] lg:text-sm font-bold uppercase tracking-tight shrink-0">Pagos del Año</h3>
             <button onClick={() => setVerTodo(!verTodo)} className="text-[9px] font-black uppercase tracking-widest bg-slate-200 px-2 py-1 rounded hover:bg-slate-300 transition-colors">
                {verTodo ? 'Ver Últimos 3 Meses' : 'Ver Todos los Meses'}
             </button>
          </div>
          <div className="w-full sm:max-w-sm relative">
             <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
             <input 
               type="text" 
               placeholder="Buscar gimnasta (A-Z)..." 
               value={searchTermGlobal}
               onChange={e => setSearchTermGlobal(e.target.value)}
               className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-lg text-xs font-bold uppercase outline-none focus:ring-2 focus:ring-purple-500 transition-all"
             />
          </div>
        </div>
        <div className="overflow-auto max-h-[65vh]">
          <table className="w-full text-left bg-white relative" style={{ minWidth: is2027Onwards ? '1000px' : 'auto' }}>
            <thead className="sticky top-0 z-20 shadow-sm">
              <tr className="text-[10px] uppercase text-slate-400 tracking-wider bg-slate-50 border-b border-slate-100">
                <th className="p-4 font-black sticky left-0 top-0 bg-slate-50 border-r border-slate-100 z-30 w-48 shadow-sm">Gimnasta</th>
                {is2027Onwards && (
                  <>
                    <th className="p-3 font-black text-center w-24 sticky left-[192px] top-0 bg-slate-50 border-r border-slate-100 z-30 shadow-sm">Matrícula</th>
                    <th className="p-3 font-black text-center w-24 sticky left-[288px] top-0 bg-slate-50 border-r border-slate-100 z-30 shadow-sm">Seguro</th>
                  </>
                )}
                {visibleMonths.map((mesIndex) => {
                  const m = MESES[mesIndex - 1];
                  return (
                    <th key={m} className={`p-3 font-black text-center w-16 sticky top-0 ${(today.getMonth() === mesIndex - 1 && yearFil === today.getFullYear()) ? 'bg-purple-100 text-purple-700' : 'bg-slate-50'} z-20 shadow-sm`}>
                      {m}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={13} className="py-8 text-center text-xs font-bold uppercase text-slate-500">Cargando datos...</td></tr>
              ) : alumnas
                  .filter(a => a.estado !== 'inactiva' && a.nombre_completo?.toLowerCase().includes(searchTermGlobal.toLowerCase()))
                  .sort((a, b) => (a.nombre_completo || '').localeCompare(b.nombre_completo || ''))
                  .map(alu => {
                const aluCuotas = cuotas[alu.id] || [];
                return (
                  <tr key={alu.id} className="hover:bg-slate-50 transition-colors group">
                    <td 
                      onClick={() => setSelectedHistoryAlumna(alu)}
                      className="p-4 text-xs font-black cursor-pointer hover:text-purple-600 sticky left-0 bg-white group-hover:bg-slate-50 border-r border-slate-100 z-10 truncate max-w-48 transition-colors uppercase"
                    >
                      {alu.nombre_completo}
                    </td>
                    {is2027Onwards && (
                      <>
                        <td className="p-2 text-center border-r border-slate-100">
                           <span className="block w-full h-8 rounded bg-slate-100 text-slate-400 flex items-center justify-center font-bold text-[10px]" title="Próximamente">N/A</span>
                        </td>
                        <td className="p-2 text-center border-r border-slate-100">
                           <span className="block w-full h-8 rounded bg-slate-100 text-slate-400 flex items-center justify-center font-bold text-[10px]" title="Próximamente">N/A</span>
                        </td>
                      </>
                    )}
                    {visibleMonths.map((mesIndex) => {
                      const c = aluCuotas.find(x => x.mes === mesIndex);
                      const isExento = mesIndex <= 4;
                      
                      if (!c) {
                        return <td key={mesIndex} className="p-2 text-center">
                          {isExento ? (
                            <span className="block w-full h-8 rounded bg-slate-100 text-slate-400 flex items-center justify-center font-bold text-xs" title="Exento">EX</span>
                          ) : (
                            <button 
                              onClick={() => openModal({ alumna_id: alu.id, mes: mesIndex, anio: yearFil, isNew: true })}
                              className="w-full h-8 rounded flex justify-center items-center font-bold text-xs text-slate-300 hover:bg-slate-100 hover:text-slate-500 transition-colors"
                            >
                              -
                            </button>
                          )}
                        </td>;
                      }
                      
                      const isPagado = c.estado === 'pagado';
                      const isVencido = c.estado === 'vencido';
                      
                      return (
                        <td key={mesIndex} className="p-2 text-center">
                          <button 
                            onClick={() => { if(!isPagado && !isExento) openModal(c); }}
                            title={isPagado ? `Pagado: $${c.monto}` : isExento ? 'Exento' : `Pendiente: $${c.monto}`}
                            disabled={isPagado || (!isPagado && isExento)}
                            className={`w-full h-8 rounded flex justify-center items-center font-bold text-xs transition-colors ${
                              isPagado ? 'bg-emerald-100 text-emerald-700 cursor-default' : 
                              isExento ? 'bg-slate-100 text-slate-400 cursor-default' :
                              isVencido ? 'bg-red-100 text-red-700 hover:bg-red-200' : 
                              'bg-amber-100 text-amber-700 hover:bg-amber-200'
                            }`}
                          >
                            {isPagado ? '✔' : isExento ? 'EX' : isVencido ? '!' : '-'}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {selectedCuota && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[70] p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            <h2 className="text-xl font-bold mb-4">Registrar Pago</h2>
            <p className="text-sm text-gray-600 mb-4 bg-gray-50 p-3 rounded">
              Gimnasta: <b>{alumnas.find(a => a.id === selectedCuota.alumna_id)?.nombre_completo}</b><br/>
              Mes: {MESES[selectedCuota.mes - 1]} {yearFil}
            </p>
            <form onSubmit={handlePagar} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Monto ($)</label>
                <input type="number" required value={monto} onChange={e => setMonto(e.target.value)} className="w-full border p-2 rounded" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-1">Fecha de pago</label>
                  <input type="date" required value={fechaPago} onChange={e => setFechaPago(e.target.value)} className="w-full border p-2 rounded" />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Método</label>
                  <select value={metodo} onChange={e => setMetodo(e.target.value)} className="w-full border p-2 rounded">
                    <option value="efectivo">Efectivo</option>
                    <option value="transferencia">Transferencia</option>
                    <option value="debito">Débito</option>
                    <option value="otro">Otro</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Notas opcionales</label>
                <input type="text" value={notas} onChange={e => setNotas(e.target.value)} className="w-full border p-2 rounded" />
              </div>
              
              <div className="flex gap-3 justify-end pt-4">
                <button type="button" onClick={() => setSelectedCuota(null)} className="px-4 py-2 bg-slate-100 rounded text-slate-600 text-[10px] font-bold uppercase tracking-widest hover:bg-slate-200">Cancelar</button>
                <button type="submit" className="px-4 py-2 bg-purple-600 text-white rounded text-[10px] font-bold uppercase tracking-widest hover:bg-purple-700">Guardar Pago</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cobrar Modal Global */}
      {isCobrarOpen && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md p-6 overflow-visible">
            <h2 className="text-sm font-bold uppercase tracking-tight mb-4">Cobrar Cuota</h2>
            <form onSubmit={handlePagarCobrarGlobal} className="space-y-4">
              <div className="relative">
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Buscar Gimnasta (Apellido/Nombre)</label>
                <input 
                  type="text"
                  required 
                  autoComplete="off"
                  value={searchTerm}
                  onChange={e => {
                    setSearchTerm(e.target.value);
                    const matchedAlu = alumnas.find(a => a.nombre_completo === e.target.value);
                    setCobrarForm({...cobrarForm, alumna_id: matchedAlu ? matchedAlu.id : ''});
                  }}
                  placeholder="Ej: Pérez María..."
                  className="w-full bg-slate-50 border-slate-200 text-xs font-bold border p-3 rounded outline-none uppercase text-slate-600 focus:ring-purple-500 focus:border-purple-500"
                />
                 {searchTerm.length > 2 && !cobrarForm.alumna_id && (
                  <div className="absolute z-50 w-full mt-1 bg-white border border-slate-200 rounded shadow-2xl max-h-48 overflow-y-auto">
                    {alumnas
                      .filter(a => a.estado !== 'inactiva' && a.nombre_completo.toLowerCase().includes(searchTerm.toLowerCase()))
                      .map(a => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => {
                            setSearchTerm(a.nombre_completo);
                            setCobrarForm({...cobrarForm, alumna_id: a.id});
                          }}
                          className="w-full text-left px-3 py-2.5 text-xs font-bold uppercase hover:bg-slate-50 text-slate-700 border-b border-slate-100 last:border-0"
                        >
                          {a.nombre_completo}
                        </button>
                      ))
                    }
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Mes a Cobrar</label>
                  <select required value={cobrarForm.mes_target} onChange={e => setCobrarForm({...cobrarForm, mes_target: e.target.value})} className="w-full bg-slate-50 border-slate-200 text-xs font-bold border p-3 rounded outline-none uppercase text-slate-600 focus:ring-purple-500 focus:border-purple-500">
                    {MESES.map((m, i) => <option key={i} value={i+1}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Monto ($)</label>
                  <input type="number" required value={cobrarForm.monto} onChange={e => setCobrarForm({...cobrarForm, monto: e.target.value})} className="w-full bg-slate-50 border-slate-200 text-xs font-bold border p-3 rounded outline-none focus:ring-purple-500 focus:border-purple-500" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Fecha</label>
                  <input type="date" required value={cobrarForm.fecha} onChange={e => setCobrarForm({...cobrarForm, fecha: e.target.value})} className="w-full bg-slate-50 border-slate-200 text-xs font-bold border p-3 rounded outline-none focus:ring-purple-500 focus:border-purple-500 text-slate-500 uppercase" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Método</label>
                  <select required value={cobrarForm.metodo} onChange={e => setCobrarForm({...cobrarForm, metodo: e.target.value})} className="w-full bg-slate-50 border-slate-200 text-xs font-bold border p-3 rounded outline-none uppercase text-slate-600 focus:ring-purple-500 focus:border-purple-500">
                    <option value="transferencia">Transferencia</option>
                    <option value="efectivo">Efectivo</option>
                    <option value="debito">Débito</option>
                  </select>
                </div>
              </div>
              
              <div className="flex gap-3 justify-end pt-4 border-t border-slate-100 mt-4">
                <button type="button" onClick={() => { setIsCobrarOpen(false); setSearchTerm(''); }} className="px-4 py-2 bg-slate-100 rounded text-slate-600 text-[10px] font-bold uppercase tracking-widest hover:bg-slate-200">Cancelar</button>
                <button type="submit" disabled={!cobrarForm.alumna_id} className="px-4 py-2 bg-purple-600 text-white rounded text-[10px] font-bold uppercase tracking-widest hover:bg-purple-700 disabled:opacity-50">Completar Cobro</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Historial Modal */}
      {selectedHistoryAlumna && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex justify-center items-center z-[60] p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[90vh] overflow-hidden border border-slate-200">
             <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                <div>
                   <h2 className="text-sm font-black uppercase tracking-tight text-slate-800">Historial de Pagos - {selectedHistoryAlumna.nombre_completo}</h2>
                   <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">Año {yearFil}</p>
                </div>
                <button onClick={() => setSelectedHistoryAlumna(null)} className="text-slate-300 hover:text-slate-600 transition-colors">
                   <XCircle className="w-8 h-8"/>
                </button>
             </div>
             
             <div className="flex-1 overflow-y-auto p-6 bg-white">
                <table className="w-full text-left">
                   <thead>
                      <tr className="text-[10px] uppercase text-slate-400 tracking-widest font-black border-b border-slate-100">
                         <th className="pb-4">Mes</th>
                         <th className="pb-4">Estado</th>
                         <th className="pb-4 text-center">Fecha Pago</th>
                         <th className="pb-4 text-center">Monto</th>
                         <th className="pb-4 text-center">Método</th>
                         <th className="pb-4 text-right">Acciones</th>
                      </tr>
                   </thead>
                   <tbody className="divide-y divide-slate-50">
                      {MESES.map((m, idx) => {
                         const mesIndex = idx + 1;
                         const c = (cuotas[selectedHistoryAlumna.id] || []).find(x => x.mes === mesIndex);
                         return (
                            <tr key={idx} className="hover:bg-slate-50 transition-colors group">
                               <td className="py-4 text-xs font-bold uppercase text-slate-500">{m}</td>
                               <td className="py-4">
                                  <span className={`text-[9px] font-black uppercase px-2 py-1 rounded-full ${
                                    c?.estado === 'pagado' ? 'bg-emerald-100 text-emerald-700' : 
                                    mesIndex <= 4 ? 'bg-slate-100 text-slate-400' : 'bg-amber-100 text-amber-700'
                                  }`}>
                                     {c?.estado === 'pagado' ? 'Pagado' : mesIndex <= 4 ? 'Exento' : 'Pendiente'}
                                  </span>
                               </td>
                               <td className="py-4 text-xs text-slate-500 font-medium text-center">
                                  {c?.fecha_pago ? (c.fecha_pago?.toDate ? c.fecha_pago.toDate().toLocaleDateString() : new Date(c.fecha_pago).toLocaleDateString()) : '-'}
                               </td>
                               <td className="py-4 text-xs font-bold text-slate-700 text-center">
                                  {c?.monto ? `$${c.monto}` : '-'}
                               </td>
                               <td className="py-4 text-[10px] font-black uppercase text-purple-600 text-center">
                                  {c?.metodo_pago || '-'}
                               </td>
                               <td className="py-4 text-right">
                                  {c && (
                                     <button 
                                        onClick={() => handleDeleteCuota(c.id)}
                                        className="text-red-400 hover:text-red-600 transition-colors p-1"
                                        title="Eliminar registro"
                                     >
                                        <Trash2 className="w-4 h-4"/>
                                     </button>
                                  )}
                               </td>
                            </tr>
                         );
                      })}
                   </tbody>
                </table>
             </div>
             <div className="p-4 bg-slate-50 border-t border-slate-100 text-right">
                <button onClick={() => setSelectedHistoryAlumna(null)} className="px-6 py-2 bg-slate-800 text-white rounded-lg text-[10px] font-black uppercase tracking-widest hover:bg-slate-900 transition-colors shadow-lg">Cerrar Historial</button>
             </div>
          </div>
        </div>
      )}

      {/* Modal Deudoras */}
      {isDeudorasOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex justify-center items-center z-[60] p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[90vh] overflow-hidden border border-slate-200">
             <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                <div>
                   <h2 className="text-sm font-black uppercase tracking-tight text-slate-800">Gimnastas con Deuda</h2>
                   <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">Cuotas pendientes hasta el mes actual ({yearFil})</p>
                </div>
                <div className="flex items-center gap-4">
                   <select
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 bg-white"
                      value={deudorasMesFiltro}
                      onChange={(e) => setDeudorasMesFiltro(e.target.value === 'todos' ? 'todos' : Number(e.target.value))}
                   >
                      <option value="todos">Todos los meses</option>
                      {MESES.map((m, i) => (
                         <option key={i} value={i + 1}>{m}</option>
                      ))}
                   </select>
                   <button onClick={() => setIsDeudorasOpen(false)} className="text-slate-300 hover:text-slate-600 transition-colors">
                      <XCircle className="w-8 h-8"/>
                   </button>
                </div>
             </div>
             
             <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
                <div className="mb-4">
                  <input 
                    type="text" 
                    placeholder="Buscar gimnasta (A-Z)..." 
                    value={deudorasSearch}
                    onChange={e => setDeudorasSearch(e.target.value)}
                    className="w-full pl-4 pr-4 py-2 bg-white border border-slate-200 rounded-lg text-xs font-bold uppercase outline-none focus:ring-2 focus:ring-purple-500 transition-all shadow-sm"
                  />
                </div>
                {getDeudoras().length === 0 ? (
                   <div className="flex flex-col items-center justify-center py-12 text-slate-400">
                     <span className="text-4xl mb-2">🎉</span>
                     <p className="text-sm font-bold uppercase tracking-widest">No hay deudoras para este periodo.</p>
                   </div>
                ) : (
                  <div className="overflow-x-auto bg-white rounded-xl shadow-sm border border-slate-100">
                    <table className="w-full text-left">
                      <thead>
                        <tr className="text-[10px] uppercase text-slate-400 tracking-wider bg-slate-50 border-b border-slate-100">
                          <th className="px-4 py-3 font-black">Gimnasta</th>
                          <th className="px-4 py-3 font-black">Meses Adeudados</th>
                          <th className="px-4 py-3 font-black text-center">Cant.</th>
                          <th className="px-4 py-3 font-black text-right">Deuda Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {getDeudoras().map((d, i) => (
                          <tr key={i} className="hover:bg-red-50/30 transition-colors">
                            <td className="px-4 py-3 text-xs font-black uppercase text-slate-800">{d.nombre}</td>
                            <td className="px-4 py-3">
                               <div className="flex flex-wrap gap-1">
                                  {d.meses.map((m: string) => (
                                    <span key={m} className="text-[9px] font-black bg-red-50 text-red-600 border border-red-100 px-1.5 py-0.5 rounded uppercase tracking-wider">
                                      {m}
                                    </span>
                                  ))}
                               </div>
                            </td>
                            <td className="px-4 py-3 text-xs font-bold text-slate-600 text-center">{d.cantidadMeses}</td>
                            <td className="px-4 py-3 text-xs font-black text-red-600 text-right">
                               {d.deudaTotal > 0 ? new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(d.deudaTotal) : 'S/D'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
             </div>
             <div className="p-4 bg-slate-50 border-t border-slate-100 text-right">
                <button onClick={() => setIsDeudorasOpen(false)} className="px-6 py-2 bg-slate-800 text-white rounded-lg text-[10px] font-black uppercase tracking-widest hover:bg-slate-900 transition-colors shadow-lg">Cerrar</button>
             </div>
          </div>
        </div>
      )}

      {/* Modal Listado Cuotas Pagadas */}
      {isListadoCuotasOpen && (() => {
        const listado = getListadoCuotasPagadas();
        const totalRecaudado = listado.reduce((acc, item) => acc + item.monto, 0);
        return (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex justify-center items-center z-[60] p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl flex flex-col max-h-[90vh] overflow-hidden border border-slate-200">
               <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-50/50">
                  <div>
                     <h2 className="text-sm font-black uppercase tracking-tight text-slate-800">Listado de Cuotas Pagadas</h2>
                     <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">
                       Año {yearFil} · {listado.length} {listado.length === 1 ? 'pago' : 'pagos'} · Total {new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(totalRecaudado)}
                     </p>
                  </div>
                  <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
                     <select
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 bg-white outline-none focus:ring-2 focus:ring-purple-500"
                        value={listadoMesFiltro}
                        onChange={(e) => setListadoMesFiltro(e.target.value === 'todos' ? 'todos' : Number(e.target.value))}
                     >
                        <option value="todos">Todos los meses</option>
                        {MESES.map((m, i) => (
                           <option key={i} value={i + 1}>{m}</option>
                        ))}
                     </select>
                     <button
                        type="button"
                        onClick={handleExportListadoCuotas}
                        disabled={listado.length === 0}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[10px] font-bold uppercase tracking-wider hover:bg-emerald-700 transition-colors disabled:opacity-50"
                     >
                        <Download className="w-3.5 h-3.5" />
                        <span>Exportar Excel</span>
                     </button>
                     <button onClick={() => setIsListadoCuotasOpen(false)} className="text-slate-300 hover:text-slate-600 transition-colors">
                        <XCircle className="w-8 h-8"/>
                     </button>
                  </div>
               </div>
               
               <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
                  <div className="mb-4">
                    <input 
                      type="text" 
                      placeholder="Buscar gimnasta (A-Z)..." 
                      value={listadoSearch}
                      onChange={e => setListadoSearch(e.target.value)}
                      className="w-full pl-4 pr-4 py-2 bg-white border border-slate-200 rounded-lg text-xs font-bold uppercase outline-none focus:ring-2 focus:ring-purple-500 transition-all shadow-sm"
                    />
                  </div>
                  {listado.length === 0 ? (
                     <div className="flex flex-col items-center justify-center py-12 text-slate-400">
                       <p className="text-sm font-bold uppercase tracking-widest">No hay cuotas pagadas para este periodo.</p>
                     </div>
                  ) : (
                    <div className="overflow-x-auto bg-white rounded-xl shadow-sm border border-slate-100">
                      <table className="w-full text-left">
                        <thead>
                          <tr className="text-[10px] uppercase text-slate-400 tracking-wider bg-slate-50 border-b border-slate-100">
                            <th className="px-4 py-3 font-black">Gimnasta</th>
                            <th className="px-4 py-3 font-black">DNI</th>
                            <th className="px-4 py-3 font-black text-center">Mes</th>
                            <th className="px-4 py-3 font-black text-center">Fecha Pago</th>
                            <th className="px-4 py-3 font-black text-center">Método</th>
                            <th className="px-4 py-3 font-black text-right">Monto</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {listado.map((item) => (
                            <tr key={item.id || `${item.alumna_id}-${item.mes}`} className="hover:bg-emerald-50/30 transition-colors">
                              <td className="px-4 py-3 text-xs font-black uppercase text-slate-800">{item.nombre}</td>
                              <td className="px-4 py-3 text-xs font-medium text-slate-500">{item.dni}</td>
                              <td className="px-4 py-3 text-center">
                                <span className="text-[9px] font-black bg-emerald-50 text-emerald-700 border border-emerald-100 px-2 py-0.5 rounded uppercase tracking-wider">
                                  {item.mesNombre}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-xs font-medium text-slate-500 text-center">{item.fechaPago}</td>
                              <td className="px-4 py-3 text-[10px] font-black uppercase text-purple-600 text-center">{item.metodo}</td>
                              <td className="px-4 py-3 text-xs font-black text-emerald-700 text-right">
                                {item.monto > 0 ? new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(item.monto) : '$0'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
               </div>
               <div className="p-4 bg-slate-50 border-t border-slate-100 text-right">
                  <button onClick={() => setIsListadoCuotasOpen(false)} className="px-6 py-2 bg-slate-800 text-white rounded-lg text-[10px] font-black uppercase tracking-widest hover:bg-slate-900 transition-colors shadow-lg">Cerrar</button>
               </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
