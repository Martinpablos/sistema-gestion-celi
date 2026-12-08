import { db } from "./app.js";
import { collection, addDoc, getDocs, doc, updateDoc, deleteDoc, getDoc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// 1. Cargar y renderizar la tabla de Clientes
export async function cargarClientes() {
    const tabla = document.getElementById("tabla-clientes");
    if (!tabla) return;

    tabla.innerHTML = "";

    try {
        const querySnapshot = await getDocs(collection(db, "clientes"));

        let listaClientes = [];
        querySnapshot.forEach((docSnap) => {
            listaClientes.push({ id: docSnap.id, ...docSnap.data() });
        });

        listaClientes.sort((a, b) => {
            const nombreA = a.nombre || "";
            const nombreB = b.nombre || "";
            return nombreA.localeCompare(nombreB);
        });

        listaClientes.forEach((c) => {
            const deudaNum = Number(c.deuda) || 0;
            const nombreSeguro = (c.nombre || "").replace(/'/g, "\\'");
                
            tabla.innerHTML += `
                <tr>
                    <td>${c.nombre || ""}</td>
                    <td>${c.dni || "S/N"}</td>
                    <td>${c.telefono || "-"}</td>
                    <td>$${deudaNum.toFixed(2)}</td>
                    <td>
                        <button type="button" class="btn btn-sm btn-outline-success me-1" onclick="abrirModalPago('${c.id}', '${nombreSeguro}', ${deudaNum})">💵 Pagar</button>
                        <button type="button" class="btn btn-sm btn-outline-secondary me-1" onclick="editarCliente('${c.id}')">Editar</button>
                        <button type="button" class="btn btn-sm btn-outline-danger" onclick="eliminarCliente('${c.id}')">Eliminar</button>
                    </td>
                </tr>
            `;
        });
    } catch (e) {
        console.error("Error al cargar clientes: ", e);
    }
}

// 2. Guardar o actualizar cliente desde el formulario
async function guardarCliente(e) {
    if (e) e.preventDefault();

    const id = document.getElementById("clienteId")?.value || "";
    const nombre = document.getElementById("nombreCliente")?.value.trim() || "";
    const dni = document.getElementById("dniCliente")?.value.trim() || "";
    const telefono = document.getElementById("telefonoCliente")?.value.trim() || "";

    if (!nombre) {
        alert("Ingresá el nombre del cliente.");
        return;
    }

    try {
        if (id) {
            const refDoc = doc(db, "clientes", id);
            await updateDoc(refDoc, { nombre, dni, telefono });
        } else {
            await addDoc(collection(db, "clientes"), {
                nombre,
                dni,
                telefono,
                deuda: 0
            });
        }

        const formCliente = document.getElementById("formCliente");
        if (formCliente) formCliente.reset();
        const inputId = document.getElementById("clienteId");
        if (inputId) inputId.value = "";

        if (document.activeElement) document.activeElement.blur();
        const modalElement = document.getElementById("modalCliente");
        if (modalElement && window.bootstrap?.Modal) {
            bootstrap.Modal.getOrCreateInstance(modalElement).hide();
        }

        await cargarClientes();
    } catch (e) {
        console.error("Error al guardar cliente: ", e);
        alert("Hubo un error al guardar el cliente.");
    }
}

// 3. Preparar edición de cliente
window.editarCliente = async function(id) {
    try {
        const docRef = doc(db, "clientes", id);
        const docSnap = await getDoc(docRef);

        if (docSnap.exists()) {
            const cliente = docSnap.data();
            document.getElementById("clienteId").value = id;
            document.getElementById("nombreCliente").value = cliente.nombre || "";
            document.getElementById("dniCliente").value = cliente.dni || "";
            document.getElementById("telefonoCliente").value = cliente.telefono || "";
            const titulo = document.getElementById("tituloModalCliente");
            if (titulo) titulo.textContent = "Editar Cliente";

            const modalElement = document.getElementById("modalCliente");
            if (modalElement && window.bootstrap?.Modal) {
                bootstrap.Modal.getOrCreateInstance(modalElement).show();
            }
        }
    } catch (e) {
        console.error("Error al cargar cliente para editar: ", e);
    }
};

// 4. Eliminar cliente
window.eliminarCliente = async function(id) {
    if (!confirm("¿Estás seguro de que querés eliminar este cliente?")) return;

    try {
        await deleteDoc(doc(db, "clientes", id));
        await cargarClientes();
    } catch (e) {
        console.error("Error al eliminar cliente: ", e);
    }
};

// 5. Buscador de Clientes
export function inicializarBuscadorClientes() {
    const buscadorClientes = document.getElementById("buscadorClientes");
    if (buscadorClientes && !buscadorClientes.dataset.listenerAttached) {
        buscadorClientes.dataset.listenerAttached = "true";
        buscadorClientes.addEventListener("input", (e) => {
            const texto = e.target.value.toLowerCase();
            const filas = document.querySelectorAll("#tabla-clientes tr");

            filas.forEach(fila => {
                const textoFila = fila.textContent.toLowerCase();
                fila.style.display = textoFila.includes(texto) ? "" : "none";
            });
        });
    }
}

// 6. Abrir modal para registrar pago de deuda
window.abrirModalPago = function(id, nombre, deudaActual) {
    const deudaNum = Number(deudaActual) || 0;
    document.getElementById("pagoClienteId").value = id;
    const tituloPago = document.getElementById("tituloModalPago");
    if (tituloPago) {
        tituloPago.textContent = `Registrar Pago: ${nombre} (Deuda actual: $${deudaNum.toFixed(2)})`;
    }
    const montoInput = document.getElementById("montoPago");
    if (montoInput) montoInput.value = "";

    const modalElement = document.getElementById("modalPago");
    if (modalElement && window.bootstrap?.Modal) {
        bootstrap.Modal.getOrCreateInstance(modalElement).show();
    }
};

// 7. Procesar el pago del cliente
async function procesarPagoCliente(e) {
    if (e) e.preventDefault();

    const idCliente = document.getElementById("pagoClienteId")?.value || "";
    const montoAbonado = Number(document.getElementById("montoPago")?.value) || 0;

    if (montoAbonado <= 0) {
        alert("Por favor, ingresá un monto válido.");
        return;
    }

    try {
        const refCliente = doc(db, "clientes", idCliente);
        const snapCliente = await getDoc(refCliente);

        if (snapCliente.exists()) {
            const dataCliente = snapCliente.data();
            const deudaActual = Number(dataCliente.deuda) || 0;
            const nuevaDeuda = Math.max(0, deudaActual - montoAbonado);

            await updateDoc(refCliente, { deuda: nuevaDeuda });

            await addDoc(collection(db, "pagosClientes"), {
                idCliente,
                nombreCliente: dataCliente.nombre,
                monto: montoAbonado,
                fecha: new Date()
            });

            alert(`¡Pago registrado con éxito! Nueva deuda: $${nuevaDeuda.toFixed(2)}`);

            if (document.activeElement) document.activeElement.blur();
            const modalElement = document.getElementById("modalPago");
            if (modalElement && window.bootstrap?.Modal) {
                bootstrap.Modal.getOrCreateInstance(modalElement).hide();
            }

            const formPago = document.getElementById("formPago");
            if (formPago) formPago.reset();

            await cargarClientes();
        }
    } catch (error) {
        console.error("Error al registrar el pago: ", error);
        alert("Hubo un error al procesar el pago.");
    }
}

export function configurarEventosClientes() {
    const formCliente = document.getElementById("formCliente");
    if (formCliente && !formCliente.dataset.listenerAttached) {
        formCliente.dataset.listenerAttached = "true";
        formCliente.addEventListener("submit", guardarCliente);
    }

    const formPago = document.getElementById("formPago");
    if (formPago && !formPago.dataset.listenerAttached) {
        formPago.dataset.listenerAttached = "true";
        formPago.addEventListener("submit", procesarPagoCliente);
    }

    inicializarBuscadorClientes();
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", configurarEventosClientes);
} else {
    configurarEventosClientes();
}