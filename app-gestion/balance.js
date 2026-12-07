import { db } from "./app.js";
import { collection, getDocs, addDoc, doc, deleteDoc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// 1. Cargar Gastos, Ventas y Calcular Balance Financiero con Filtro de Mes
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

    try {
        const snapGastos = await getDocs(collection(db, "gastos"));
        let totalGastosMes = 0;

        snapGastos.forEach((docSnap) => {
            const g = docSnap.data();
            const id = docSnap.id;
            const monto = Number(g.monto) || 0;

            let fechaGastoObj = new Date();
            let fechaStr = "Hoy";

            if (g.fecha) {
                if (typeof g.fecha.toDate === "function") {
                    fechaGastoObj = g.fecha.toDate();
                    fechaStr = fechaGastoObj.toLocaleDateString("es-AR");
                } else if (typeof g.fecha === "string") {
                    const partes = g.fecha.split("-");
                    if (partes.length === 3) {
                        fechaGastoObj = new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]));
                        fechaStr = `${partes[2]}/${partes[1]}/${partes[0]}`;
                    }
                }
            }

            const esDelMes =
                fechaGastoObj.getMonth() === mesSeleccionado &&
                fechaGastoObj.getFullYear() === anioSeleccionado;

            if (esDelMes) {
                totalGastosMes += monto;
                tablaGastos.innerHTML += `
                    <tr>
                        <td>${fechaStr}</td>
                        <td><strong>${g.concepto || "Sin concepto"}</strong></td>
                        <td><span class="badge bg-secondary">${g.categoria || "varios"}</span></td>
                        <td class="text-danger fw-bold">-$${monto.toFixed(2)}</td>
                        <td>
                            <button type="button" class="btn btn-sm btn-outline-danger" onclick="window.eliminarGasto('${id}')">🗑️</button>
                        </td>
                    </tr>
                `;
            }
        });

        const snapVentas = await getDocs(collection(db, "ventas"));
        let ventaDiaria = 0;
        let ventaSemanal = 0;
        let ventaMensualTotal = 0;

        const ahora = new Date();
        ahora.setHours(0, 0, 0, 0);

        const hace7Dias = new Date();
        hace7Dias.setDate(hace7Dias.getDate() - 7);

        snapVentas.forEach((docSnap) => {
            const v = docSnap.data();
            const totalVenta = Number(v.total) || 0;

            if (v.fecha && typeof v.fecha.toDate === "function") {
                const fechaVenta = v.fecha.toDate();

                if (
                    fechaVenta.getMonth() === mesSeleccionado &&
                    fechaVenta.getFullYear() === anioSeleccionado
                ) {
                    ventaMensualTotal += totalVenta;
                }

                if (fechaVenta >= hace7Dias) {
                    ventaSemanal += totalVenta;
                }

                if (fechaVenta >= ahora) {
                    ventaDiaria += totalVenta;
                }
            }
        });

        const gananciaMensualNeta = ventaMensualTotal - totalGastosMes;

        const elDiaria = document.getElementById("ventaDiaria") || document.getElementById("gananciaDiaria");
        const elSemanal = document.getElementById("ventaSemanal") || document.getElementById("gananciaSemanal");
        const elVentaMensual = document.getElementById("ventaMensualTotal");
        const elGananciaMensual = document.getElementById("gananciaMensualNeta") || document.getElementById("gananciaMensual");

        if (elDiaria) elDiaria.textContent = `$${ventaDiaria.toFixed(2)}`;
        if (elSemanal) elSemanal.textContent = `$${ventaSemanal.toFixed(2)}`;
        if (elVentaMensual) elVentaMensual.textContent = `$${ventaMensualTotal.toFixed(2)}`;
        if (elGananciaMensual) elGananciaMensual.textContent = `$${gananciaMensualNeta.toFixed(2)}`;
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
            : new Date().toISOString().split("T")[0];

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
            fecha: fechaSeleccionada
        });

        const formGasto = document.getElementById("formGasto");
        if (formGasto) formGasto.reset();

        if (fechaEl) {
            fechaEl.value = new Date().toISOString().split("T")[0];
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
        inputFecha.value = new Date().toISOString().split("T")[0];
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

        // Si hay un botón submit dentro o con id btnGuardarGasto, lo respaldamos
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