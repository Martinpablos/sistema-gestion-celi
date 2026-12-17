import { db } from "./app.js";
import { collection, getDocs, addDoc, doc, updateDoc, deleteDoc, getDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

let carrito = [];
let pagosCombinados = [];

const MEDIOS_PAGO_LABELS = {
    efectivo: "EFECTIVO",
    transferencia: "TRANSFERENCIA",
    cuenta_corriente: "CUENTA CORRIENTE",
    tarjeta_debito: "TARJETA DE DÉBITO",
    tarjeta_credito: "TARJETA DE CRÉDITO",
    qr: "QR",
    combinado: "COMBINADO"
};

function normalizarMedioPago(medioPago) {
    return String(medioPago || "").toLowerCase().trim();
}

function formatearMedioPago(medioPago) {
    const clave = normalizarMedioPago(medioPago);
    return MEDIOS_PAGO_LABELS[clave] || clave.replace(/_/g, " ").toUpperCase();
}

function obtenerBadgeMedioPago(medioPago) {
    const clave = normalizarMedioPago(medioPago);
    if (clave === "efectivo") return "bg-success";
    if (clave === "transferencia") return "bg-primary";
    if (clave === "cuenta_corriente") return "bg-danger";
    if (clave === "tarjeta_debito") return "bg-info text-dark";
    if (clave === "tarjeta_credito") return "bg-dark";
    if (clave === "qr") return "bg-warning text-dark";
    if (clave === "combinado") return "bg-purple text-white bg-secondary";
    return "bg-secondary";
}

function formatearTextoPagosVenta(venta) {
    if (Array.isArray(venta.pagos) && venta.pagos.length > 0) {
        return venta.pagos
            .map(p => `${formatearMedioPago(p.medio)} ($${formatearARS(p.monto)})`)
            .join(" + ");
    }
    return formatearMedioPago(venta.medioPago);
}

// Redondea siempre hacia arriba de a $100
function redondearPrecio(precio) {
    const monto = Number(precio) || 0;
    if (monto <= 0) return 0;
    return Math.ceil(monto / 100) * 100;
}

function formatearARS(numero) {
    return (Number(numero) || 0).toLocaleString("es-AR");
}

function obtenerTimestampVenta(venta) {
    if (typeof venta.ordenCreacion === "number") {
        return venta.ordenCreacion;
    }
    if (venta.fecha && typeof venta.fecha.toMillis === "function") {
        return venta.fecha.toMillis();
    }
    if (venta.fecha && typeof venta.fecha.toDate === "function") {
        return venta.fecha.toDate().getTime();
    }
    return 0;
}

function renderizarPagosCombinados(totalVenta = 0) {
    const contenedor = document.getElementById("listaPagosCombinados");
    if (!contenedor) return;

    if (pagosCombinados.length === 0) {
        contenedor.innerHTML = `<div class="small text-muted">Sin pagos combinados cargados.</div>`;
        return;
    }

    const sumaPagos = pagosCombinados.reduce((acc, p) => acc + (Number(p.monto) || 0), 0);
    const diferencia = totalVenta - sumaPagos;

    const filas = pagosCombinados.map((p, idx) => `
        <div class="d-flex justify-content-between align-items-center border rounded px-2 py-1 mb-1 small bg-light">
            <span><strong>${formatearMedioPago(p.medio)}</strong>: $${formatearARS(p.monto)}</span>
            <button type="button" class="btn btn-sm btn-outline-danger py-0 px-1" onclick="window.eliminarPagoCombinado(${idx})">✕</button>
        </div>
    `).join("");

    let estadoSuma = "";
    if (totalVenta > 0) {
        if (Math.abs(diferencia) < 0.01) {
            estadoSuma = `<div class="small text-success fw-semibold mt-1">✓ Monto cubierto al 100%</div>`;
        } else if (diferencia > 0) {
            estadoSuma = `<div class="small text-warning text-dark mt-1">Faltan cubrir: $${formatearARS(diferencia)}</div>`;
        } else {
            estadoSuma = `<div class="small text-danger mt-1">Supera el total por: $${formatearARS(Math.abs(diferencia))}</div>`;
        }
    }

    contenedor.innerHTML = `${filas}${estadoSuma}`;
}

window.eliminarPagoCombinado = function(index) {
    pagosCombinados.splice(index, 1);
    const totalCarrito = carrito.reduce((acc, item) => acc + (Number(item.subtotal) || 0), 0);
    renderizarPagosCombinados(totalCarrito);
};

export function configurarPagosCombinados() {
    const btnAgregarPago = document.getElementById("btnAgregarPagoCombinado");
    if (!btnAgregarPago || btnAgregarPago.dataset.listenerAttached) return;

    btnAgregarPago.dataset.listenerAttached = "true";
    btnAgregarPago.addEventListener("click", () => {
        const selectMedio = document.getElementById("medioPagoCombinado") || document.getElementById("medioPago");
        const inputMonto = document.getElementById("montoPagoCombinado");

        const medio = normalizarMedioPago(selectMedio ? selectMedio.value : "");
        const monto = inputMonto ? Number(inputMonto.value) : 0;

        if (!medio || medio === "combinado") {
            alert("Seleccioná un medio de pago válido.");
            return;
        }

        if (isNaN(monto) || monto <= 0) {
            alert("Ingresá un monto mayor a 0.");
            return;
        }

        pagosCombinados.push({ medio, monto });
        if (inputMonto) inputMonto.value = "";

        const totalCarrito = carrito.reduce((acc, item) => acc + (Number(item.subtotal) || 0), 0);
        renderizarPagosCombinados(totalCarrito);
    });
}

function renderizarResumenMediosPago(ventasList) {
    const contenedor = document.getElementById("resumenMediosPago");
    if (!contenedor) return;

    const totalesPorMedio = new Map();

    ventasList.forEach((venta) => {
        if (Array.isArray(venta.pagos) && venta.pagos.length > 0) {
            venta.pagos.forEach((p) => {
                const clave = normalizarMedioPago(p.medio) || "sin_especificar";
                const actual = totalesPorMedio.get(clave) || { cantidad: 0, total: 0 };
                actual.cantidad += 1;
                actual.total += Number(p.monto) || 0;
                totalesPorMedio.set(clave, actual);
            });
        } else {
            const clave = normalizarMedioPago(venta.medioPago) || "sin_especificar";
            const actual = totalesPorMedio.get(clave) || { cantidad: 0, total: 0 };
            actual.cantidad += 1;
            actual.total += Number(venta.total) || 0;
            totalesPorMedio.set(clave, actual);
        }
    });

    if (totalesPorMedio.size === 0) {
        contenedor.innerHTML = `<div class="small text-muted">Sin ventas para resumir por medio de pago.</div>`;
        return;
    }

    const badges = Array.from(totalesPorMedio.entries()).map(([clave, info]) => {
        const badgeClass = obtenerBadgeMedioPago(clave);
        return `
            <span class="badge ${badgeClass} p-2">
                ${formatearMedioPago(clave)}: ${info.cantidad} (${formatearARS(info.total)} ARS)
            </span>
        `;
    }).join("");

    contenedor.innerHTML = `<div class="d-flex flex-wrap gap-2">${badges}</div>`;
}

// 1. Cargar los selects de Clientes y Productos en la pantalla de ventas
export async function inicializarSelectsVenta() {
    const selectCliente = document.getElementById("selectCliente");
    const selectProducto = document.getElementById("selectProductoVenta");

    if (!selectCliente || !selectProducto) return;

    // Cargar Clientes ordenados alfabéticamente
    selectCliente.innerHTML = `<option value="">Seleccionar cliente...</option>`;
    const snapClientes = await getDocs(collection(db, "clientes"));
    const clientes = [];
    snapClientes.forEach(docSnap => {
        clientes.push({ id: docSnap.id, ...docSnap.data() });
    });
    clientes.sort((a, b) => (a.nombre || "").localeCompare(b.nombre || ""));
    clientes.forEach(c => {
        selectCliente.innerHTML += `<option value="${c.id}">${c.nombre} (DNI: ${c.dni || 'S/N'})</option>`;
    });

    // Cargar Productos Terminados ordenados alfabéticamente (con precio minorista y mayorista redondeados)
    selectProducto.innerHTML = `<option value="">Seleccionar producto...</option>`;
    const snapRecetas = await getDocs(collection(db, "recetas"));
    const productos = [];
    snapRecetas.forEach(docSnap => {
        const r = docSnap.data();
        if (r.tipo === "producto_final" || r.tipo === "final") {
            productos.push({ id: docSnap.id, ...r });
        }
    });
    productos.sort((a, b) => (a.nombre || "").localeCompare(b.nombre || ""));

    productos.forEach(r => {
        const costo = Number(r.costoUnitario) || 0;
        const margenMin = r.margenMinorista !== undefined ? Number(r.margenMinorista) : 100;
        const margenMay = r.margenMayorista !== undefined ? Number(r.margenMayorista) : 50;

        const precioMinorista = redondearPrecio(costo * (1 + margenMin / 100));
        const precioMayorista = redondearPrecio(costo * (1 + margenMay / 100));

        selectProducto.innerHTML += `
            <option
                value="${r.id}"
                data-nombre="${r.nombre}"
                data-precio-minorista="${precioMinorista}"
                data-precio-mayorista="${precioMayorista}"
                data-stock="${r.stock || 0}"
            >
                ${r.nombre} - Stock: ${r.stock || 0}u. (Min: $${formatearARS(precioMinorista)} | May: $${formatearARS(precioMayorista)})
            </option>
        `;
    });
}

// 2. Manejo del Carrito (minorista/mayorista, precio manual y pendiente a entregar sin stock)
export function configurarCarrito() {
    const btnAgregar = document.getElementById("btnAgregarCarrito");
    if (!btnAgregar) return;

    btnAgregar.addEventListener("click", () => {
        const selectProd = document.getElementById("selectProductoVenta");
        const cantidadInput = document.getElementById("cantidadVenta");
        const selectTipoPrecio = document.getElementById("tipoPrecioVenta");
        const inputPrecioManual = document.getElementById("precioManualVenta");

        const idProducto = selectProd.value;
        if (!idProducto) {
            alert("Seleccioná un producto.");
            return;
        }

        const option = selectProd.options[selectProd.selectedIndex];
        const nombre = option.getAttribute("data-nombre");
        const precioMin = redondearPrecio(Number(option.getAttribute("data-precio-minorista")));
        const precioMay = redondearPrecio(Number(option.getAttribute("data-precio-mayorista")));
        const stockDisponible = Number(option.getAttribute("data-stock")) || 0;
        const cantidad = Number(cantidadInput.value);

        if (cantidad <= 0) {
            alert("La cantidad debe ser mayor a 0.");
            return;
        }

        // Determinar si es minorista o mayorista
        let tipoPrecio = "minorista";
        if (selectTipoPrecio) {
            tipoPrecio = selectTipoPrecio.value === "mayorista" ? "mayorista" : "minorista";
        } else {
            const usarMayorista = confirm(
                `¿Cargar "${nombre}" a precio MAYORISTA ($${formatearARS(precioMay)})?\nAceptar = Mayorista | Cancelar = Minorista ($${formatearARS(precioMin)})`
            );
            tipoPrecio = usarMayorista ? "mayorista" : "minorista";
        }

        const precioBase = tipoPrecio === "mayorista" ? precioMay : precioMin;
        const precioManual = inputPrecioManual && inputPrecioManual.value.trim() !== ""
            ? Number(inputPrecioManual.value)
            : NaN;

        if (inputPrecioManual && inputPrecioManual.value.trim() !== "" && (isNaN(precioManual) || precioManual < 0)) {
            alert("Ingresá un precio unitario válido.");
            return;
        }

        const precio = !isNaN(precioManual) && precioManual >= 0 ? precioManual : precioBase;
        const claveItem = `${idProducto}_${tipoPrecio}_${precio}`;

        const itemExistente = carrito.find(item => (item.claveItem || `${item.idProducto}_${item.tipoPrecio || "minorista"}_${item.precioUnitario}`) === claveItem);
        const cantidadTotalNueva = (itemExistente ? itemExistente.cantidad : 0) + cantidad;

        // Cuántas unidades salen de stock ahora y cuántas quedan pendientes a entregar
        const unidadesConStock = Math.min(cantidadTotalNueva, stockDisponible);
        const unidadesPendientes = Math.max(0, cantidadTotalNueva - stockDisponible);
        const pendienteEntrega = unidadesPendientes > 0;

        if (pendienteEntrega) {
            alert(`Sin stock suficiente (${stockDisponible}u. disponibles). Se cargará como encargo: ${unidadesPendientes}u. quedarán "Pendiente a entregar".`);
        }

        if (itemExistente) {
            itemExistente.cantidad = cantidadTotalNueva;
            itemExistente.unidadesConStock = unidadesConStock;
            itemExistente.unidadesPendientes = unidadesPendientes;
            itemExistente.pendienteEntrega = pendienteEntrega;
            itemExistente.subtotal = itemExistente.cantidad * itemExistente.precioUnitario;
        } else {
            carrito.push({
                claveItem,
                idProducto,
                nombre,
                tipoPrecio,
                cantidad: cantidadTotalNueva,
                unidadesConStock,
                unidadesPendientes,
                pendienteEntrega,
                precioUnitario: precio,
                subtotal: cantidadTotalNueva * precio
            });
        }

        if (inputPrecioManual) {
            inputPrecioManual.value = "";
        }

        renderizarCarrito();
    });
}

function renderizarCarrito() {
    const tabla = document.getElementById("tabla-carrito");
    const spanTotal = document.getElementById("totalCarrito");
    if (!tabla) return;

    tabla.innerHTML = "";
    let totalGeneral = 0;

    carrito.forEach((item, index) => {
        totalGeneral += item.subtotal;
        const badgeTipo = item.tipoPrecio === "mayorista"
            ? `<span class="badge bg-primary ms-1">Mayorista</span>`
            : `<span class="badge bg-secondary ms-1">Minorista</span>`;

        const badgeEstado = item.pendienteEntrega
            ? `<span class="badge bg-warning text-dark ms-1">Pendiente a entregar (${item.unidadesPendientes}u.)</span>`
            : `<span class="badge bg-success ms-1">Listo para entregar</span>`;

        tabla.innerHTML += `
            <tr>
                <td>
                    ${item.nombre}
                    ${badgeTipo}
                    ${badgeEstado}
                    <div class="small text-muted">$${formatearARS(item.precioUnitario)} c/u</div>
                </td>
                <td>${item.cantidad}</td>
                <td>$${formatearARS(item.subtotal)}</td>
                <td>
                    <button type="button" class="btn btn-sm btn-outline-danger" onclick="window.eliminarItemCarrito(${index})">❌</button>
                </td>
            </tr>
        `;
    });

    if (spanTotal) {
        spanTotal.textContent = formatearARS(totalGeneral);
    }

    renderizarPagosCombinados(totalGeneral);
}

window.eliminarItemCarrito = function(index) {
    carrito.splice(index, 1);
    renderizarCarrito();
};

function resolverPagosParaVenta(medioPagoSeleccionado, totalVenta) {
    if (medioPagoSeleccionado !== "combinado") {
        if (pagosCombinados.length > 0) {
            const suma = pagosCombinados.reduce((acc, p) => acc + (Number(p.monto) || 0), 0);
            if (Math.abs(suma - totalVenta) > 0.01) {
                alert(`La suma de los pagos combinados ($${formatearARS(suma)}) no coincide con el total de la venta ($${formatearARS(totalVenta)}).`);
                return null;
            }
            return { medioPago: "combinado", pagos: [...pagosCombinados] };
        }
        return {
            medioPago: medioPagoSeleccionado,
            pagos: [{ medio: medioPagoSeleccionado, monto: totalVenta }]
        };
    }

    // Si eligió "combinado", usar pagosCombinados si ya cargó varios, o pedir 2 pagos rápidos si no hay lista
    let lista = [...pagosCombinados];
    if (lista.length < 2) {
        const primerMedio = normalizarMedioPago(prompt("Primer medio de pago (efectivo, transferencia, tarjeta_debito, tarjeta_credito, qr, cuenta_corriente):", "efectivo"));
        if (!primerMedio) return null;

        const primerMonto = Number(prompt(`Total de la venta: $${formatearARS(totalVenta)}. ¿Cuánto paga con ${primerMedio}?`, ""));
        if (isNaN(primerMonto) || primerMonto <= 0 || primerMonto >= totalVenta) {
            alert("Ingresá un monto válido mayor a 0 y menor al total de la venta.");
            return null;
        }

        const segundoMedio = normalizarMedioPago(prompt("Segundo medio de pago (efectivo, transferencia, tarjeta_debito, tarjeta_credito, qr, cuenta_corriente):", "transferencia"));
        if (!segundoMedio) return null;

        const restante = Number((totalVenta - primerMonto).toFixed(2));
        lista = [
            { medio: primerMedio, monto: primerMonto },
            { medio: segundoMedio, monto: restante }
        ];
    }

    const sumaLista = lista.reduce((acc, p) => acc + (Number(p.monto) || 0), 0);
    if (Math.abs(sumaLista - totalVenta) > 0.01) {
        alert(`Los pagos combinados suman $${formatearARS(sumaLista)}, pero el total de la venta es $${formatearARS(totalVenta)}.`);
        return null;
    }

    return { medioPago: "combinado", pagos: lista };
}

// 3. Registrar la Venta en Firebase
export function configurarRegistroVenta() {
    configurarPagosCombinados();

    const btnRegistrar = document.getElementById("btnRegistrarVenta");
    if (!btnRegistrar) return;

    btnRegistrar.addEventListener("click", async () => {
        const selectClienteEl = document.getElementById("selectCliente");
        const medioPagoEl = document.getElementById("medioPago");

        const idCliente = selectClienteEl ? selectClienteEl.value : "";
        const medioPagoRaw = normalizarMedioPago(medioPagoEl ? medioPagoEl.value : "efectivo");

        if (!idCliente) {
            alert("Por favor, seleccioná un cliente para registrar la venta.");
            return;
        }

        if (!medioPagoRaw) {
            alert("Por favor, seleccioná un medio de pago.");
            return;
        }

        if (carrito.length === 0) {
            alert("El carrito está vacío.");
            return;
        }

        const totalVenta = carrito.reduce((acc, item) => acc + item.subtotal, 0);
        const resuelto = resolverPagosParaVenta(medioPagoRaw, totalVenta);
        if (!resuelto) return;

        const tienePendientes = carrito.some(item => item.pendienteEntrega);
        const estadoEntrega = tienePendientes ? "pendiente_entrega" : "entregado";

        try {
            // A. Registrar la venta en la colección "ventas" con orden de carga exacto
            await addDoc(collection(db, "ventas"), {
                idCliente,
                items: carrito,
                total: totalVenta,
                medioPago: resuelto.medioPago,
                pagos: resuelto.pagos,
                estadoEntrega,
                ordenCreacion: Date.now(),
                fecha: serverTimestamp()
            });

            // B. Descontar stock solo de las unidades disponibles (unidadesConStock)
            for (const item of carrito) {
                const idReceta = item.idProducto;
                const cantidadADescontar = item.unidadesConStock !== undefined
                    ? Number(item.unidadesConStock)
                    : Number(item.cantidad) || 0;

                if (cantidadADescontar <= 0) continue;

                const refReceta = doc(db, "recetas", idReceta);
                const snapReceta = await getDoc(refReceta);

                if (snapReceta.exists()) {
                    const recetaData = snapReceta.data();

                    // 1. Descontar stock del producto terminado
                    const stockActualReceta = Number(recetaData.stock) || 0;
                    const nuevoStockReceta = Math.max(0, stockActualReceta - cantidadADescontar);
                    await updateDoc(refReceta, { stock: nuevoStockReceta });

                    // 2. Descontar stock de cada materia prima/ingrediente utilizado
                    if (recetaData.ingredientes && Array.isArray(recetaData.ingredientes)) {
                        for (const ing of recetaData.ingredientes) {
                            if (ing.idInsumo && ing.idInsumo !== "no-encontrado") {
                                const totalDescontar = ing.cantidadUsada * cantidadADescontar;

                                const refMateria = doc(db, "materiaPrima", ing.idInsumo);
                                const snapMateria = await getDoc(refMateria);

                                if (snapMateria.exists()) {
                                    const materiaData = snapMateria.data();
                                    const stockMateriaActual = Number(materiaData.stock) || 0;
                                    const nuevoStockMateria = Math.max(0, stockMateriaActual - totalDescontar);

                                    await updateDoc(refMateria, { stock: nuevoStockMateria });
                                }
                            }
                        }
                    }
                }
            }

            // C. Si es Cuenta Corriente (simple o combinada), sumar la deuda correspondiente al cliente
            const montoCuentaCorriente = resuelto.pagos
                .filter(p => normalizarMedioPago(p.medio) === "cuenta_corriente")
                .reduce((acc, p) => acc + (Number(p.monto) || 0), 0);

            if (montoCuentaCorriente > 0) {
                const refCliente = doc(db, "clientes", idCliente);
                const snapCliente = await getDoc(refCliente);
                if (snapCliente.exists()) {
                    const deudaActual = Number(snapCliente.data().deuda) || 0;
                    await updateDoc(refCliente, { deuda: deudaActual + montoCuentaCorriente });
                }
            }

            alert(
                tienePendientes
                    ? "¡Venta registrada! Quedaron productos marcados como 'Pendiente a entregar'."
                    : "¡Venta registrada con éxito y stock actualizado!"
            );

            // Limpiar carrito, pagos combinados y formulario
            carrito = [];
            pagosCombinados = [];
            renderizarCarrito();
            const formVentaEl = document.getElementById("formVenta");
            if (formVentaEl) formVentaEl.reset();
            await inicializarSelectsVenta();
            await cargarRegistroDiario();

        } catch (e) {
            console.error("Error al registrar la venta: ", e);
            alert("Hubo un error al registrar la venta.");
        }
    });
}

// Marcar una venta/encargo como entregado y descontar unidades pendientes
window.marcarComoEntregado = async function(idVenta) {
    try {
        const refVenta = doc(db, "ventas", idVenta);
        const snapVenta = await getDoc(refVenta);
        if (!snapVenta.exists()) return;

        const venta = snapVenta.data();
        if (venta.estadoEntrega === "entregado") return;

        const itemsActualizados = Array.isArray(venta.items) ? [...venta.items] : [];

        for (let i = 0; i < itemsActualizados.length; i++) {
            const item = itemsActualizados[i];
            const pendientes = Number(item.unidadesPendientes) || 0;

            if (item.pendienteEntrega && pendientes > 0 && item.idProducto) {
                const refReceta = doc(db, "recetas", item.idProducto);
                const snapReceta = await getDoc(refReceta);

                if (snapReceta.exists()) {
                    const recetaData = snapReceta.data();

                    // 1. Descontar unidades pendientes del producto terminado
                    const stockActualReceta = Number(recetaData.stock) || 0;
                    const nuevoStockReceta = Math.max(0, stockActualReceta - pendientes);
                    await updateDoc(refReceta, { stock: nuevoStockReceta });

                    // 2. Descontar materia prima proporcional a esas unidades pendientes
                    if (Array.isArray(recetaData.ingredientes)) {
                        for (const ing of recetaData.ingredientes) {
                            if (ing.idInsumo && ing.idInsumo !== "no-encontrado") {
                                const totalDescontar = (Number(ing.cantidadUsada) || 0) * pendientes;
                                const refMateria = doc(db, "materiaPrima", ing.idInsumo);
                                const snapMateria = await getDoc(refMateria);

                                if (snapMateria.exists()) {
                                    const materiaData = snapMateria.data();
                                    const stockMateriaActual = Number(materiaData.stock) || 0;
                                    const nuevoStockMateria = Math.max(0, stockMateriaActual - totalDescontar);
                                    await updateDoc(refMateria, { stock: nuevoStockMateria });
                                }
                            }
                        }
                    }
                }

                // Marcar el ítem como ya entregado
                itemsActualizados[i] = {
                    ...item,
                    pendienteEntrega: false,
                    unidadesPendientes: 0,
                    unidadesConStock: (Number(item.unidadesConStock) || 0) + pendientes
                };
            }
        }

        await updateDoc(refVenta, {
            estadoEntrega: "entregado",
            items: itemsActualizados
        });

        await inicializarSelectsVenta();
        await cargarRegistroDiario();
    } catch (e) {
        console.error("Error al marcar como entregado: ", e);
        alert("No se pudo actualizar el estado de entrega ni el stock.");
    }
};

// Borrar/cancelar una venta y devolver al stock los productos e insumos descontados
window.eliminarVenta = async function(idVenta) {
    if (!confirm("¿Estás seguro de que querés cancelar/borrar esta venta? Se devolverá el stock descontado.")) return;

    try {
        const refVenta = doc(db, "ventas", idVenta);
        const snapVenta = await getDoc(refVenta);

        if (snapVenta.exists()) {
            const venta = snapVenta.data();
            const items = Array.isArray(venta.items) ? venta.items : [];

            for (const item of items) {
                if (!item.idProducto) continue;

                // Cuántas unidades de este ítem habían salido efectivamente del stock
                let unidadesADevolver = 0;
                if (venta.estadoEntrega === "entregado" && !item.pendienteEntrega) {
                    unidadesADevolver = Number(item.cantidad) || 0;
                } else if (item.unidadesConStock !== undefined) {
                    unidadesADevolver = Number(item.unidadesConStock) || 0;
                } else {
                    const cantTotal = Number(item.cantidad) || 0;
                    const cantPend = Number(item.unidadesPendientes) || 0;
                    unidadesADevolver = Math.max(0, cantTotal - cantPend);
                }

                if (unidadesADevolver <= 0) continue;

                const refReceta = doc(db, "recetas", item.idProducto);
                const snapReceta = await getDoc(refReceta);

                if (snapReceta.exists()) {
                    const recetaData = snapReceta.data();

                    // 1. Devolver stock del producto terminado
                    const stockActualReceta = Number(recetaData.stock) || 0;
                    await updateDoc(refReceta, {
                        stock: stockActualReceta + unidadesADevolver
                    });

                    // 2. Devolver stock proporcional de cada materia prima utilizada
                    if (Array.isArray(recetaData.ingredientes)) {
                        for (const ing of recetaData.ingredientes) {
                            if (ing.idInsumo && ing.idInsumo !== "no-encontrado") {
                                const totalDevolver = (Number(ing.cantidadUsada) || 0) * unidadesADevolver;
                                const refMateria = doc(db, "materiaPrima", ing.idInsumo);
                                const snapMateria = await getDoc(refMateria);

                                if (snapMateria.exists()) {
                                    const materiaData = snapMateria.data();
                                    const stockMateriaActual = Number(materiaData.stock) || 0;
                                    await updateDoc(refMateria, {
                                        stock: stockMateriaActual + totalDevolver
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }

        await deleteDoc(refVenta);
        await inicializarSelectsVenta();
        await cargarRegistroDiario();
    } catch (e) {
        console.error("Error al borrar la venta: ", e);
        alert("No se pudo borrar la venta ni restaurar el stock.");
    }
};

// Ver el detalle completo de una venta en un modal sin descargar PDF
window.verDetalleVenta = async function(idVenta) {
    const contenedor = document.getElementById("contenidoDetalleVenta");
    const footer = document.getElementById("footerDetalleVenta");
    const modalEl = document.getElementById("modalDetalleVenta");

    if (!contenedor || !modalEl) return;

    contenedor.innerHTML = `<p class="text-muted mb-0">Cargando detalle...</p>`;
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();

    try {
        const snapVenta = await getDoc(doc(db, "ventas", idVenta));
        if (!snapVenta.exists()) {
            contenedor.innerHTML = `<p class="text-danger mb-0">No se encontró la venta.</p>`;
            return;
        }

        const venta = snapVenta.data();
        let nombreCliente = "Consumidor final";

        if (venta.idCliente) {
            const snapCliente = await getDoc(doc(db, "clientes", venta.idCliente));
            if (snapCliente.exists()) {
                nombreCliente = snapCliente.data().nombre || nombreCliente;
            }
        }

        const fechaTexto = venta.fecha?.toDate
            ? venta.fecha.toDate().toLocaleString("es-AR", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit"
            })
            : "Sin fecha";

        const esPendiente = venta.estadoEntrega === "pendiente_entrega" ||
            (Array.isArray(venta.items) && venta.items.some(i => i.pendienteEntrega));

        const items = Array.isArray(venta.items) ? venta.items : [];
        const filasItems = items.map(item => {
            const cant = Number(item.cantidad) || 0;
            const unit = Number(item.precioUnitario) || 0;
            const sub = Number(item.subtotal) || (cant * unit);
            const listaBadge = item.tipoPrecio === "mayorista"
                ? ` <span class="badge bg-primary">May.</span>`
                : "";
            const pendienteTag = item.pendienteEntrega
                ? ` <span class="badge bg-warning text-dark">Pend: ${item.unidadesPendientes || 0}u.</span>`
                : "";

            return `
                <tr>
                    <td>${item.nombre || "Producto"}${listaBadge}${pendienteTag}</td>
                    <td class="text-center">${cant}</td>
                    <td class="text-end">$${formatearARS(unit)}</td>
                    <td class="text-end fw-semibold">$${formatearARS(sub)}</td>
                </tr>
            `;
        }).join("");

        contenedor.innerHTML = `
            <div class="mb-3 small">
                <div><strong>Cliente:</strong> ${nombreCliente}</div>
                <div><strong>Fecha:</strong> ${fechaTexto}</div>
                <div><strong>Medio de pago:</strong> ${formatearTextoPagosVenta(venta)}</div>
                <div><strong>Estado:</strong> ${esPendiente ? "Pendiente a entregar" : "Entregado"}</div>
            </div>
            <div class="table-responsive">
                <table class="table table-sm align-middle mb-2">
                    <thead>
                        <tr>
                            <th>Producto</th>
                            <th class="text-center">Cant.</th>
                            <th class="text-end">Unit.</th>
                            <th class="text-end">Subtotal</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${filasItems || `<tr><td colspan="4" class="text-muted text-center">Sin ítems</td></tr>`}
                    </tbody>
                </table>
            </div>
            <div class="d-flex justify-content-between align-items-center border-top pt-2">
                <span class="fw-bold">Total</span>
                <span class="fs-5 fw-bold text-success">$${formatearARS(venta.total || 0)}</span>
            </div>
        `;

        if (footer) {
            footer.innerHTML = `
                <button type="button" class="btn btn-outline-secondary" onclick="window.descargarTicketPDF('${idVenta}')">Descargar PDF</button>
                <button type="button" class="btn btn-dark" data-bs-dismiss="modal">Cerrar</button>
            `;
        }
    } catch (e) {
        console.error("Error al obtener detalle de venta:", e);
        contenedor.innerHTML = `<p class="text-danger mb-0">Error al cargar el detalle de la venta.</p>`;
    }
};

// Generar y descargar ticket de venta en PDF (incluyendo precio unitario y subtotal)
window.descargarTicketPDF = async function(idVenta) {
    try {
        if (!window.jspdf || !window.jspdf.jsPDF) {
            alert("No se cargó la librería jsPDF. Agregá el script en tu HTML principal.");
            return;
        }

        const snapVenta = await getDoc(doc(db, "ventas", idVenta));
        if (!snapVenta.exists()) {
            alert("No se encontró la venta.");
            return;
        }

        const venta = snapVenta.data();
        let nombreCliente = "Consumidor final";

        if (venta.idCliente) {
            const snapCliente = await getDoc(doc(db, "clientes", venta.idCliente));
            if (snapCliente.exists()) {
                nombreCliente = snapCliente.data().nombre || nombreCliente;
            }
        }

        const items = Array.isArray(venta.items) ? venta.items : [];
        const extrasPago = Array.isArray(venta.pagos) && venta.pagos.length > 1 ? venta.pagos.length * 4 : 0;
        const altoTicket = Math.max(125, 78 + items.length * 10 + extrasPago);

        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({ unit: "mm", format: [80, altoTicket] });

        let y = 10;
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(12);
        pdf.text("CELICITA", 40, y, { align: "center" });

        y += 5;
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(8);
        pdf.text("Ticket de Venta", 40, y, { align: "center" });

        const fechaTexto = venta.fecha?.toDate
            ? venta.fecha.toDate().toLocaleString("es-AR", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit"
            })
            : new Date().toLocaleString("es-AR");

        y += 6;
        pdf.text(`Fecha: ${fechaTexto}`, 5, y);
        y += 4;
        pdf.text(`Cliente: ${String(nombreCliente).slice(0, 28)}`, 5, y);
        y += 4;
        pdf.text(`Pago: ${String(formatearTextoPagosVenta(venta)).slice(0, 42)}`, 5, y);

        if (Array.isArray(venta.pagos) && venta.pagos.length > 1) {
            venta.pagos.forEach((p) => {
                y += 4;
                pdf.text(`  - ${formatearMedioPago(p.medio)}: $${formatearARS(p.monto)}`, 5, y);
            });
        }

        if (venta.estadoEntrega === "pendiente_entrega" || items.some(i => i.pendienteEntrega)) {
            y += 4;
            pdf.setFont("helvetica", "bold");
            pdf.text("Estado: PENDIENTE A ENTREGAR", 5, y);
            pdf.setFont("helvetica", "normal");
        }

        y += 4;
        pdf.line(5, y, 75, y);
        y += 5;

        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(7.5);
        pdf.text("Producto", 5, y);
        pdf.text("Cant.", 36, y, { align: "right" });
        pdf.text("Unit.", 55, y, { align: "right" });
        pdf.text("Subt.", 75, y, { align: "right" });
        y += 4;
        pdf.setFont("helvetica", "normal");

        items.forEach((item) => {
            const nombreCorto = String(item.nombre || "Producto").slice(0, 17);
            const cant = Number(item.cantidad) || 0;
            const unit = Number(item.precioUnitario) || 0;
            const sub = Number(item.subtotal) || (cant * unit);

            pdf.text(nombreCorto, 5, y);
            pdf.text(`${cant}`, 36, y, { align: "right" });
            pdf.text(`$${formatearARS(unit)}`, 55, y, { align: "right" });
            pdf.text(`$${formatearARS(sub)}`, 75, y, { align: "right" });
            y += 4.5;
        });

        y += 1;
        pdf.line(5, y, 75, y);
        y += 6;

        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(10);
        pdf.text(`TOTAL: $${formatearARS(venta.total || 0)}`, 75, y, { align: "right" });

        y += 7;
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(8);
        pdf.text("¡Gracias por su compra!", 40, y, { align: "center" });

        pdf.save(`ticket-${idVenta.slice(0, 6)}.pdf`);
    } catch (e) {
        console.error("Error al generar PDF: ", e);
        alert("No se pudo generar el ticket en PDF.");
    }
};

// 4. Cargar el Registro Diario de Ventas (más reciente primero, de arriba hacia abajo)
export async function cargarRegistroDiario(filtro = "todos") {
    const tabla = document.getElementById("tabla-registro-diario");
    if (!tabla) return;

    tabla.innerHTML = "";
    const filtroNormalizado = normalizarMedioPago(filtro) || "todos";

    try {
        const [snapVentas, snapClientes] = await Promise.all([
            getDocs(collection(db, "ventas")),
            getDocs(collection(db, "clientes"))
        ]);

        const clientesMap = {};
        snapClientes.forEach((docCliente) => {
            const cData = docCliente.data();
            clientesMap[docCliente.id] = cData.nombre || "Sin nombre";
        });

        const ventasFiltradas = [];
        snapVentas.forEach((docSnap) => {
            const venta = docSnap.data();
            const medioVenta = normalizarMedioPago(venta.medioPago);
            const coincidePago =
                filtroNormalizado === "todos" ||
                medioVenta === filtroNormalizado ||
                (Array.isArray(venta.pagos) && venta.pagos.some(p => normalizarMedioPago(p.medio) === filtroNormalizado));

            if (coincidePago) {
                ventasFiltradas.push({
                    id: docSnap.id,
                    ...venta,
                    medioPago: medioVenta,
                    _ts: obtenerTimestampVenta(venta)
                });
            }
        });

        // Ordenar de arriba hacia abajo: la última venta cargada aparece primera
        ventasFiltradas.sort((a, b) => b._ts - a._ts);

        renderizarResumenMediosPago(ventasFiltradas);

        ventasFiltradas.forEach((venta) => {
            const esPendiente = venta.estadoEntrega === "pendiente_entrega" ||
                (Array.isArray(venta.items) && venta.items.some(i => i.pendienteEntrega));

            const nombreCliente = venta.idCliente && clientesMap[venta.idCliente]
                ? clientesMap[venta.idCliente]
                : "Consumidor final";

            const badgeClass = obtenerBadgeMedioPago(venta.medioPago);

            const estadoBadge = esPendiente
                ? `<span class="badge bg-warning text-dark">Pendiente a entregar</span>`
                : `<span class="badge bg-light text-dark border">Entregado</span>`;

            const botonEntregar = esPendiente
                ? `<button type="button" class="btn btn-sm btn-outline-success me-1" onclick="window.marcarComoEntregado('${venta.id}')">Marcar entregado</button>`
                : "";

            const cantItems = Array.isArray(venta.items) ? venta.items.length : 0;

            tabla.innerHTML += `
                <tr class="border-bottom">
                    <td class="py-2">
                        <div class="d-flex justify-content-between align-items-center">
                            <div>
                                <span class="badge ${badgeClass}">${formatearMedioPago(venta.medioPago)}</span>
                                ${estadoBadge}
                            </div>
                            <span class="fw-bold text-success">$${formatearARS(venta.total)}</span>
                        </div>
                        <div class="small text-muted mt-1">${formatearTextoPagosVenta(venta)}</div>
                        <div class="fw-semibold text-dark mt-1">${nombreCliente}</div>
                        <div class="d-flex justify-content-between align-items-center mt-1">
                            <small class="text-muted">Ítems: ${cantItems} prod.</small>
                            <div>
                                ${botonEntregar}
                                <button type="button" class="btn btn-sm btn-outline-dark me-1" onclick="window.verDetalleVenta('${venta.id}')">Ver</button>
                                <button type="button" class="btn btn-sm btn-outline-secondary me-1" onclick="window.descargarTicketPDF('${venta.id}')">PDF</button>
                                <button type="button" class="btn btn-sm btn-outline-danger" onclick="window.eliminarVenta('${venta.id}')">Borrar</button>
                            </div>
                        </div>
                    </td>
                </tr>
            `;
        });
    } catch (e) {
        console.error("Error al cargar registro diario: ", e);
    }
}

// 5. Configurar el desplegable (y botones opcionales) de filtro del registro diario
export function inicializarFiltrosRegistro() {
    const selectFiltro = document.getElementById("filtroMedioPago");
    if (selectFiltro && !selectFiltro.dataset.listenerAttached) {
        selectFiltro.dataset.listenerAttached = "true";
        selectFiltro.addEventListener("change", (e) => {
            cargarRegistroDiario(e.target.value);
        });
    }

    const botonesFiltro = document.querySelectorAll("[data-filtro]");
    botonesFiltro.forEach(btn => {
        if (btn.dataset.listenerAttached) return;
        btn.dataset.listenerAttached = "true";
        btn.addEventListener("click", (e) => {
            botonesFiltro.forEach(b => b.classList.remove("active"));
            e.target.classList.add("active");
            const filtro = e.target.getAttribute("data-filtro");
            if (selectFiltro) selectFiltro.value = filtro;
            cargarRegistroDiario(filtro);
        });
    });
}