import { db } from "./app.js";
import { collection, getDocs, addDoc, doc, deleteDoc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

function obtenerFechaLocalISO(date = new Date()) {
    const anio = date.getFullYear();
    const mes = String(date.getMonth() + 1).padStart(2, "0");
    const dia = String(date.getDate()).padStart(2, "0");
    return `${anio}-${mes}-${dia}`;
}

function obtenerFechaReal(registro) {
    if (registro?.fecha && typeof registro.fecha.toDate === "function") {
        return registro.fecha.toDate();
    }
    if (typeof registro?.ordenCreacion === "number") {
        return new Date(registro.ordenCreacion);
    }
    if (typeof registro?.fecha === "string") {
        const partes = registro.fecha.split("-");
        if (partes.length === 3) {
            return new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]), 12, 0, 0);
        }
    }
    return null;
}

function obtenerTimestampGasto(gasto, fechaGastoObj) {
    if (typeof gasto?.ordenCreacion === "number") {
        return gasto.ordenCreacion;
    }
    if (fechaGastoObj instanceof Date && !Number.isNaN(fechaGastoObj.getTime())) {
        return fechaGastoObj.getTime();
    }
    return 0;
}

function obtenerInicioSemanaLunes(referencia = new Date()) {
    const inicio = new Date(referencia.getFullYear(), referencia.getMonth(), referencia.getDate(), 0, 0, 0, 0);
    const diaSemana = inicio.getDay(); // 0 = domingo, 1 = lunes ... 6 = sábado
    const diffLunes = diaSemana === 0 ? -6 : 1 - diaSemana;
    inicio.setDate(inicio.getDate() + diffLunes);
    return inicio;
}

function renderizarResumenDiarioMes(movimientosPorDia, contenedor, totalVentasMes, totalGastosMes, anio, mesIdx) {
    if (!contenedor) return;

    const gananciaMes = totalVentasMes - totalGastosMes;
    const nombreMes = new Date(anio, mesIdx, 1).toLocaleDateString("es-AR", {
        month: "long",
        year: "numeric"
    });

    const diasOrdenados = Array.from(movimientosPorDia.entries()).sort((a, b) => a[0] - b[0]);

    if (diasOrdenados.length === 0) {
        contenedor.innerHTML = `
            <div class="small text-muted">
                <strong>${nombreMes}</strong> — Ventas: <strong>$${totalVentasMes.toFixed(2)}</strong> |
                Gastos: <strong>$${totalGastosMes.toFixed(2)}</strong> |
                Ganancia: <strong>$${gananciaMes.toFixed(2)}</strong> (sin movimientos en este mes).
            </div>
        `;
        return;
    }

    const filas = diasOrdenados.map(([diaNum, info]) => {
        const fechaCorta = `${String(diaNum).padStart(2, "0")}/${String(mesIdx + 1).padStart(2, "0")}/${anio}`;
        const gananciaDia = info.ventas - info.gastos;
        const claseGanancia = gananciaDia >= 0 ? "text-success" : "text-danger";

        return `
            <tr>
                <td>${fechaCorta} <span class="text-muted small">(${info.cantidadVentas} vta.)</span></td>
                <td class="text-end">$${info.ventas.toFixed(2)}</td>
                <td class="text-end text-danger">-$${info.gastos.toFixed(2)}</td>
                <td class="text-end fw-bold ${claseGanancia}">$${gananciaDia.toFixed(2)}</td>
            </tr>
        `;
    }).join("");

    contenedor.innerHTML = `
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
            <span class="fw-semibold text-capitalize">Detalle diario — ${nombreMes}</span>
            <div class="d-flex flex-wrap gap-2">
                <span class="badge bg-secondary">Ventas: $${totalVentasMes.toFixed(2)}</span>
                <span class="badge bg-danger">Gastos: -$${totalGastosMes.toFixed(2)}</span>
                <span class="badge bg-success">Ganancia: $${gananciaMes.toFixed(2)}</span>
            </div>
        </div>
        <div class="table-responsive">
            <table class="table table-sm align-middle mb-0">
                <thead>
                    <tr>
                        <th>Día</th>
                        <th class="text-end">Ventas del día</th>
                        <th class="text-end">Gastos del día</th>
                        <th class="text-end">Ganancia (V - G)</th>
                    </tr>
                </thead>
                <tbody>
                    ${filas}
                </tbody>
            </table>
        </div>
    `;
}

// 1. Cargar Gastos, Ventas y Calcular Ventas + Ganancias con Filtro de Mes
export async function cargarBalanceYGastos() {
    const tablaGastos = document.getElementById("tabla-gastos");
    if (!tablaGastos) return;

    tablaGastos.innerHTML = "";

    const inputFiltroMes = document.getElementById("filtroMesBalance");
    let anioSeleccionado, mesSeleccionado;

    if (inputFiltroMes && inputFiltroMes.value) {
        const partes = inputFiltroMes.value.split("-");
        anioSeleccionado = Number(partes[0]);
        mesSeleccionado = Number(partes[1]) - 1;
    } else {
        const ahoraFiltro = new Date();
        anioSeleccionado = ahoraFiltro.getFullYear();
        mesSeleccionado = ahoraFiltro.getMonth();
        if (inputFiltroMes) {
            inputFiltroMes.value = `${anioSeleccionado}-${String(mesSeleccionado + 1).padStart(2, "0")}`;
        }
    }

    const ahoraReal = new Date();
    const inicioHoy = new Date(ahoraReal.getFullYear(), ahoraReal.getMonth(), ahoraReal.getDate(), 0, 0, 0, 0);
    const inicioSemana = obtenerInicioSemanaLunes(ahoraReal);
    const movimientosPorDia = new Map();

    try {
        const snapGastos = await getDocs(collection(db, "gastos"));
        let totalGastosMes = 0;
        let gastosHoy = 0;
        let gastosSemana = 0;
        const gastosDelMes = [];

        snapGastos.forEach((docSnap) => {
            const g = docSnap.data();
            const id = docSnap.id;
            const monto = Number(g.monto) || 0;
            const fechaGastoObj = obtenerFechaReal(g) || new Date();
            const fechaStr = fechaGastoObj.toLocaleDateString("es-AR");

            if (fechaGastoObj >= inicioHoy && fechaGastoObj <= ahoraReal) {
                gastosHoy += monto;
            }

            if (fechaGastoObj >= inicioSemana && fechaGastoObj <= ahoraReal) {
                gastosSemana += monto;
            }

            const esDelMes =
                fechaGastoObj.getMonth() === mesSeleccionado &&
                fechaGastoObj.getFullYear() === anioSeleccionado;

            if (esDelMes) {
                totalGastosMes += monto;

                const diaNum = fechaGastoObj.getDate();
                const infoDia = movimientosPorDia.get(diaNum) || {
                    cantidadVentas: 0,
                    ventas: 0,
                    gastos: 0
                };
                infoDia.gastos += monto;
                movimientosPorDia.set(diaNum, infoDia);

                gastosDelMes.push({
                    id,
                    concepto: g.concepto || "Sin concepto",
                    categoria: g.categoria || "varios",
                    monto,
                    fechaStr,
                    _ts: obtenerTimestampGasto(g, fechaGastoObj)
                });
            }
        });

        // Ordenar gastos del mes por fecha/orden de registro (más reciente primero)
        gastosDelMes.sort((a, b) => b._ts - a._ts);

        gastosDelMes.forEach((gasto) => {
            tablaGastos.innerHTML += `
                <tr>
                    <td>${gasto.fechaStr}</td>
                    <td><strong>${gasto.concepto}</strong></td>
                    <td><span class="badge bg-secondary">${gasto.categoria}</span></td>
                    <td class="text-danger fw-bold">-$${gasto.monto.toFixed(2)}</td>
                    <td>
                        <button type="button" class="btn btn-sm btn-outline-danger" onclick="window.eliminarGasto('${gasto.id}')">🗑️</button>
                    </td>
                </tr>
            `;
        });

        const snapVentas = await getDocs(collection(db, "ventas"));
        let ventasHoy = 0;
        let ventasSemana = 0;
        let ventaMensualTotal = 0;

        snapVentas.forEach((docSnap) => {
            const v = docSnap.data();
            const totalVenta = Number(v.total) || 0;
            const fechaVenta = obtenerFechaReal(v);

            if (!fechaVenta) return;

            if (fechaVenta >= inicioHoy && fechaVenta <= ahoraReal) {
                ventasHoy += totalVenta;
            }

            if (fechaVenta >= inicioSemana && fechaVenta <= ahoraReal) {
                ventasSemana += totalVenta;
            }

            if (
                fechaVenta.getMonth() === mesSeleccionado &&
                fechaVenta.getFullYear() === anioSeleccionado
            ) {
                ventaMensualTotal += totalVenta;

                const diaNum = fechaVenta.getDate();
                const infoDia = movimientosPorDia.get(diaNum) || {
                    cantidadVentas: 0,
                    ventas: 0,
                    gastos: 0
                };
                infoDia.cantidadVentas += 1;
                infoDia.ventas += totalVenta;
                movimientosPorDia.set(diaNum, infoDia);
            }
        });

        // Ganancia = Ventas - Gastos
        const gananciaDiaria = ventasHoy - gastosHoy;
        const gananciaSemanal = ventasSemana - gastosSemana;
        const gananciaMensualNeta = ventaMensualTotal - totalGastosMes;

        const elDiaria = document.getElementById("ventaDiaria") || document.getElementById("gananciaDiaria");
        const elVentasHoy = document.getElementById("ventaDiariaTotal") || document.getElementById("ventasHoyTotal");
        const elDetalleDiarioCard = document.getElementById("detalleDiarioCard");

        const elSemanal = document.getElementById("ventaSemanal") || document.getElementById("gananciaSemanal");
        const elVentasSemana = document.getElementById("ventaSemanalTotal") || document.getElementById("ventasSemanaTotal");
        const elDetalleSemanalCard = document.getElementById("detalleSemanalCard");

        const elVentaMensual = document.getElementById("ventaMensualTotal");
        const elGananciaMensual = document.getElementById("gananciaMensualNeta") || document.getElementById("gananciaMensual");
        const elDetalleDiarioMes = document.getElementById("resumenVentasDiariasMes") || document.getElementById("ventasDiariasMes");

        if (elDiaria) elDiaria.textContent = `$${gananciaDiaria.toFixed(2)}`;
        if (elVentasHoy) elVentasHoy.textContent = `$${ventasHoy.toFixed(2)}`;
        if (elDetalleDiarioCard) {
            elDetalleDiarioCard.textContent = `Ventas: $${ventasHoy.toFixed(2)} - Gastos: $${gastosHoy.toFixed(2)}`;
        }

        if (elSemanal) elSemanal.textContent = `$${gananciaSemanal.toFixed(2)}`;
        if (elVentasSemana) elVentasSemana.textContent = `$${ventasSemana.toFixed(2)}`;
        if (elDetalleSemanalCard) {
            elDetalleSemanalCard.textContent = `Ventas: $${ventasSemana.toFixed(2)} - Gastos: $${gastosSemana.toFixed(2)}`;
        }

        if (elVentaMensual) elVentaMensual.textContent = `$${ventaMensualTotal.toFixed(2)}`;
        if (elGananciaMensual) elGananciaMensual.textContent = `$${gananciaMensualNeta.toFixed(2)}`;

        renderizarResumenDiarioMes(
            movimientosPorDia,
            elDetalleDiarioMes,
            ventaMensualTotal,
            totalGastosMes,
            anioSeleccionado,
            mesSeleccionado
        );
    } catch (e) {
        console.error("Error al calcular el balance financiero: ", e);
    }
}

// Función para guardar el gasto
async function guardarNuevoGasto(e) {
    if (e) e.preventDefault();

    const conceptoEl = document.getElementById("conceptoGasto");
    const categoriaEl = document.getElementById("categoriaGasto");
    const montoEl = document.getElementById("montoGasto");
    const fechaEl = document.getElementById("fechaGasto");

    const concepto = conceptoEl ? conceptoEl.value.trim() : "";
    const categoria = categoriaEl ? categoriaEl.value : "varios";
    const monto = montoEl ? Number(montoEl.value) : 0;
    const fechaSeleccionada =
        fechaEl && fechaEl.value
            ? fechaEl.value
            : obtenerFechaLocalISO();

    if (!concepto) {
        alert("Ingresá un concepto para el gasto.");
        return;
    }

    if (isNaN(monto) || monto <= 0) {
        alert("Ingresá un monto mayor a 0.");
        return;
    }

    try {
        await addDoc(collection(db, "gastos"), {
            concepto,
            categoria,
            monto,
            fecha: fechaSeleccionada,
            ordenCreacion: Date.now()
        });

        const formGasto = document.getElementById("formGasto");
        if (formGasto) formGasto.reset();

        if (fechaEl) {
            fechaEl.value = obtenerFechaLocalISO();
        }

        const modalElement = document.getElementById("modalGasto");
        if (modalElement && window.bootstrap?.Modal) {
            const instancia = window.bootstrap.Modal.getOrCreateInstance(modalElement);
            instancia.hide();
        }

        await cargarBalanceYGastos();
    } catch (err) {
        console.error("Error al registrar gasto: ", err);
        alert("No se pudo guardar el gasto. Revisá la consola.");
    }
}

// 2. Inicializar eventos del formulario y filtro de mes
export function configurarBalanceYGastos() {
    const formGasto = document.getElementById("formGasto");
    const inputFecha = document.getElementById("fechaGasto");
    const inputFiltroMes = document.getElementById("filtroMesBalance");

    if (inputFecha && !inputFecha.value) {
        inputFecha.value = obtenerFechaLocalISO();
    }

    if (inputFiltroMes && !inputFiltroMes.dataset.listenerAttached) {
        inputFiltroMes.dataset.listenerAttached = "true";
        inputFiltroMes.addEventListener("change", () => {
            cargarBalanceYGastos();
        });
    }

    if (formGasto && !formGasto.dataset.listenerAttached) {
        formGasto.dataset.listenerAttached = "true";
        formGasto.addEventListener("submit", guardarNuevoGasto);

        const btnGuardar = formGasto.querySelector('[type="submit"]') || document.getElementById("btnGuardarGasto");
        if (btnGuardar) {
            btnGuardar.addEventListener("click", (ev) => {
                if (formGasto.checkValidity()) {
                    guardarNuevoGasto(ev);
                } else {
                    formGasto.reportValidity();
                }
            });
        }
    }
}

// Ejecutar automáticamente al cargar el módulo
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", configurarBalanceYGastos);
} else {
    configurarBalanceYGastos();
}

// 3. Eliminar gasto
window.eliminarGasto = async function(id) {
    if (confirm("¿Estás seguro de que querés eliminar este gasto?")) {
        try {
            await deleteDoc(doc(db, "gastos", id));
            await cargarBalanceYGastos();
        } catch (e) {
            console.error("Error al eliminar gasto: ", e);
        }
    }
};