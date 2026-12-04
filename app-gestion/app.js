// Importar Firebase desde los CDNs oficiales
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getFirestore, collection, addDoc, getDocs, doc, getDoc, updateDoc, deleteDoc, writeBatch } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// Tus credenciales reales de Firebase
const firebaseConfig = {
    apiKey: "AIzaSyDa4nqcc3-ZWBk51cZPxJeegvyHEYMT_hg",
    authDomain: "sistema-celi.firebaseapp.com",
    projectId: "sistema-celi",
    storageBucket: "sistema-celi.firebasestorage.app",
    messagingSenderId: "167240526122",
    appId: "1:167240526122:web:b160382d6c4087a6435653",
    measurementId: "G-39YYQFK8QV"
};

// Inicializar Firebase (solo exportamos db)
const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);

// Importar las funciones del módulo de recetas
import { cargarInsumosParaSelect, agregarFilaIngrediente, guardarOActualizarReceta, cargarRecetas } from "./recetas.js";
import { cargarStockProductos, inicializarBuscadorStock } from "./stock.js";
import { cargarListaPrecios, inicializarBuscadorPrecios } from "./precios.js";
import { cargarClientes, inicializarBuscadorClientes } from "./clientes.js";
import { inicializarSelectsVenta, configurarCarrito, configurarRegistroVenta, cargarRegistroDiario, inicializarFiltrosRegistro } from "./ventas.js";
import { cargarBalanceYGastos } from "./balance.js";
import { inicializarAutenticacionBalance } from "./auth.js";

// ==========================================
// 1. LÓGICA DE MATERIA PRIMA
// ==========================================
let idItemEnEdicion = null;

// Recalcula automáticamente el costoUnitario de todas las recetas cuando cambia una materia prima
async function recalcularTodasLasRecetas() {
    try {
        const [snapMaterias, snapRecetas] = await Promise.all([
            getDocs(collection(db, "materiaPrima")),
            getDocs(collection(db, "recetas"))
        ]);

        // Mapa de costo unitario actual de cada materia prima
        const costosMateria = {};
        snapMaterias.forEach((docSnap) => {
            const mp = docSnap.data();
            const cant = Number(mp.cantidad) || 0;
            const prec = Number(mp.precio) || 0;
            costosMateria[docSnap.id] = cant > 0 ? prec / cant : 0;
        });

        // Guardamos las recetas en memoria para resolver también sub-recetas si existieran
        const recetasMap = {};
        snapRecetas.forEach((docSnap) => {
            recetasMap[docSnap.id] = { id: docSnap.id, ...docSnap.data() };
        });

        const calcularCostoReceta = (receta, visitados = new Set()) => {
            if (!receta || visitados.has(receta.id)) return Number(receta?.costoUnitario) || 0;
            visitados.add(receta.id);

            let costoTotal = 0;
            if (Array.isArray(receta.ingredientes)) {
                receta.ingredientes.forEach((ing) => {
                    const cantUsada = Number(ing.cantidadUsada) || 0;
                    const idInsumo = ing.idInsumo;

                    if (idInsumo && costosMateria[idInsumo] !== undefined) {
                        costoTotal += costosMateria[idInsumo] * cantUsada;
                    } else if (idInsumo && recetasMap[idInsumo]) {
                        // Por si un ingrediente es otra receta / elaboración intermedia
                        const costoSubReceta = calcularCostoReceta(recetasMap[idInsumo], new Set(visitados));
                        costoTotal += costoSubReceta * cantUsada;
                    } else if (ing.costoUnitario !== undefined) {
                        costoTotal += (Number(ing.costoUnitario) || 0) * cantUsada;
                    }
                });
            }

            const rendimiento = Number(receta.rendimiento) || 1;
            return rendimiento > 0 ? costoTotal / rendimiento : 0;
        };

        const batch = writeBatch(db);
        let huboCambios = false;

        Object.values(recetasMap).forEach((receta) => {
            if (!Array.isArray(receta.ingredientes) || receta.ingredientes.length === 0) return;

            const nuevoCostoUnitario = Number(calcularCostoReceta(receta).toFixed(2));
            const costoAnterior = Number(receta.costoUnitario) || 0;

            if (Math.abs(nuevoCostoUnitario - costoAnterior) > 0.009) {
                const refReceta = doc(db, "recetas", receta.id);
                const updateData = { costoUnitario: nuevoCostoUnitario };

                if (receta.costoTotal !== undefined) {
                    const rendimiento = Number(receta.rendimiento) || 1;
                    updateData.costoTotal = Number((nuevoCostoUnitario * rendimiento).toFixed(2));
                }

                batch.update(refReceta, updateData);
                huboCambios = true;
            }
        });

        if (huboCambios) {
            await batch.commit();
        }
    } catch (e) {
        console.error("Error al recalcular costos de recetas: ", e);
    }
}

function actualizarContadorSeleccionMp() {
    const btnEliminarLote = document.getElementById("btnEliminarSeleccionadasMp");
    const checkTodos = document.getElementById("checkTodosMp");
    const checks = document.querySelectorAll(".check-mp");
    const seleccionados = document.querySelectorAll(".check-mp:checked");

    if (btnEliminarLote) {
        btnEliminarLote.textContent = `Eliminar seleccionadas (${seleccionados.length})`;
        btnEliminarLote.disabled = seleccionados.length === 0;
    }

    if (checkTodos) {
        checkTodos.checked = checks.length > 0 && seleccionados.length === checks.length;
    }
}

async function cargarMateriasPrimas() {
    const tabla = document.getElementById("tabla-materia-prima");
    if (!tabla) return;

    tabla.innerHTML = "";

    try {
        const querySnapshot = await getDocs(collection(db, "materiaPrima"));

        // 1. Pasamos los documentos a un array para poder ordenarlos
        let listaMaterias = [];
        querySnapshot.forEach((docSnap) => {
            listaMaterias.push({ id: docSnap.id, ...docSnap.data() });
        });

        // 2. Ordenamos alfabéticamente por el campo 'nombre'
        listaMaterias.sort((a, b) => {
            const nombreA = a.nombre || "";
            const nombreB = b.nombre || "";
            return nombreA.localeCompare(nombreB);
        });

        // 3. Recorremos el array ya ordenado para armar la tabla
        listaMaterias.forEach((item) => {
            const id = item.id;
            const cantidad = Number(item.cantidad) || 0;
            const precio = Number(item.precio) || 0;
            const stock = Number(item.stock) || 0;
            const proveedor = (item.proveedor || "").trim();
            const costoUnitario = cantidad > 0 ? (precio / cantidad).toFixed(2) : "0.00";

            const detalleProveedor = proveedor
                ? `<div class="small text-muted">Proveedor: ${proveedor}</div>`
                : `<div class="small text-muted">Proveedor: Sin especificar</div>`;

            tabla.innerHTML += `
                <tr>
                    <td>
                        <input type="checkbox" class="form-check-input check-mp" value="${id}" onchange="actualizarContadorSeleccionMp()">
                    </td>
                    <td>
                        <strong>${item.nombre || "Sin nombre"}</strong>
                        ${detalleProveedor}
                    </td>
                    <td>${cantidad}</td>
                    <td>$${precio}</td>
                    <td>$${costoUnitario}</td>
                    <td><span class="badge bg-success">Disponible (${stock})</span></td>
                    <td>
                        <button class="btn btn-sm btn-outline-secondary me-1" onclick="prepararEdicion('${id}')">Editar</button>
                        <button class="btn btn-sm btn-outline-danger" onclick="eliminarMateriaPrima('${id}')">Eliminar</button>
                    </td>
                </tr>
            `;
        });

        actualizarContadorSeleccionMp();

    } catch (e) {
        console.error("Error al cargar datos de Firebase: ", e);
    }
}

window.actualizarContadorSeleccionMp = actualizarContadorSeleccionMp;

window.eliminarMateriaPrima = async function(id) {
    if (confirm("¿Estás seguro de que querés eliminar esta materia prima?")) {
        try {
            await deleteDoc(doc(db, "materiaPrima", id));
            cargarMateriasPrimas();
            cargarInsumosParaSelect();
        } catch (e) {
            console.error("Error al eliminar la materia prima: ", e);
        }
    }
};

async function eliminarMateriasPrimasSeleccionadas() {
    const seleccionados = Array.from(document.querySelectorAll(".check-mp:checked")).map(cb => cb.value);
    if (seleccionados.length === 0) return;

    if (!confirm(`¿Estás seguro de que querés eliminar ${seleccionados.length} materia(s) prima(s) seleccionada(s)?`)) {
        return;
    }

    try {
        const batch = writeBatch(db);
        seleccionados.forEach((id) => {
            batch.delete(doc(db, "materiaPrima", id));
        });
        await batch.commit();

        cargarMateriasPrimas();
        cargarInsumosParaSelect();
    } catch (e) {
        console.error("Error al eliminar materias primas seleccionadas: ", e);
        alert("Hubo un error al eliminar las materias primas seleccionadas.");
    }
}

async function guardarMateriaPrima(nombre, cantidad, precio, stock, proveedor) {
    try {
        await addDoc(collection(db, "materiaPrima"), {
            nombre: nombre,
            cantidad: Number(cantidad),
            precio: Number(precio),
            stock: Number(stock),
            proveedor: (proveedor || "").trim(),
            fecha: new Date()
        });
        cargarMateriasPrimas();
        cargarInsumosParaSelect();
    } catch (e) {
        console.error("Error al guardar en Firebase: ", e);
    }
}

async function actualizarMateriaPrima(id, nombre, cantidad, precio, stock, proveedor) {
    try {
        const refDoc = doc(db, "materiaPrima", id);
        await updateDoc(refDoc, {
            nombre: nombre,
            cantidad: Number(cantidad),
            precio: Number(precio),
            stock: Number(stock),
            proveedor: (proveedor || "").trim()
        });

        // Recalculamos automáticamente los costos de las recetas y refrescamos las demás vistas
        await recalcularTodasLasRecetas();

        cargarMateriasPrimas();
        cargarInsumosParaSelect();
        cargarRecetas();
        cargarListaPrecios();
        cargarStockProductos();
        inicializarSelectsVenta();
    } catch (e) {
        console.error("Error al actualizar: ", e);
    }
}

window.prepararEdicion = async function(id) {
    try {
        const refDoc = doc(db, "materiaPrima", id);
        const snapshot = await getDoc(refDoc);

        if (snapshot.exists()) {
            const data = snapshot.data();
            document.getElementById("mpNombre").value = data.nombre || "";
            document.getElementById("mpCantidad").value = data.cantidad ?? "";
            document.getElementById("mpPrecio").value = data.precio ?? "";
            document.getElementById("mpStock").value = data.stock ?? "";
            const inputProveedor = document.getElementById("mpProveedor");
            if (inputProveedor) inputProveedor.value = data.proveedor || "";

            idItemEnEdicion = id;

            const modalEl = document.getElementById('modalMateriaPrima');
            const modal = new bootstrap.Modal(modalEl);
            modal.show();
        }
    } catch (e) {
        console.error("Error al cargar datos para editar: ", e);
    }
};

const formMateriaPrima = document.getElementById("formMateriaPrima");
if (formMateriaPrima) {
    formMateriaPrima.addEventListener("submit", async (e) => {
        e.preventDefault();

        const nombre = document.getElementById("mpNombre").value;
        const cantidad = document.getElementById("mpCantidad").value;
        const precio = document.getElementById("mpPrecio").value;
        const stock = document.getElementById("mpStock").value;
        const inputProveedor = document.getElementById("mpProveedor");
        const proveedor = inputProveedor ? inputProveedor.value : "";

        if (idItemEnEdicion) {
            await actualizarMateriaPrima(idItemEnEdicion, nombre, cantidad, precio, stock, proveedor);
            idItemEnEdicion = null;
        } else {
            await guardarMateriaPrima(nombre, cantidad, precio, stock, proveedor);
        }

        formMateriaPrima.reset();
        const modalEl = document.getElementById('modalMateriaPrima');
        const modal = bootstrap.Modal.getInstance(modalEl);
        if (modal) modal.hide();
    });
}

const buscadorMp = document.getElementById("buscadorMp");
if (buscadorMp) {
    buscadorMp.addEventListener("input", (e) => {
        const textoBusqueda = e.target.value.toLowerCase();
        const filas = document.querySelectorAll("#tabla-materia-prima tr");

        filas.forEach(fila => {
            const textoFila = fila.textContent.toLowerCase();
            if (textoFila.includes(textoBusqueda)) {
                fila.style.display = "";
            } else {
                fila.style.display = "none";
            }
        });
    });
}


// ==========================================
// 2. INICIALIZACIÓN GENERAL AL CARGAR LA PÁGINA
// ==========================================
document.addEventListener("DOMContentLoaded", () => {
    // Cargar Materia Prima
    cargarMateriasPrimas();

    // Seleccionar / deseleccionar todas las materias primas
    const checkTodosMp = document.getElementById("checkTodosMp");
    if (checkTodosMp) {
        checkTodosMp.addEventListener("change", (e) => {
            document.querySelectorAll(".check-mp").forEach(cb => {
                cb.checked = e.target.checked;
            });
            actualizarContadorSeleccionMp();
        });
    }

    // Botón eliminar seleccionadas
    const btnEliminarSeleccionadasMp = document.getElementById("btnEliminarSeleccionadasMp");
    if (btnEliminarSeleccionadasMp) {
        btnEliminarSeleccionadasMp.addEventListener("click", eliminarMateriasPrimasSeleccionadas);
    }

    // Cargar Recetas y preparar selectores
    cargarRecetas();
    cargarInsumosParaSelect();

    // Cargar Stock de Productos y Buscador
    cargarStockProductos();
    inicializarBuscadorStock();

    // Cargar Lista de Precios y Buscador
    cargarListaPrecios();
    inicializarBuscadorPrecios();

    // Dentro de DOMContentLoaded:
    cargarClientes();
    inicializarBuscadorClientes();

    inicializarSelectsVenta();
    configurarCarrito();
    configurarRegistroVenta();
    cargarRegistroDiario();
    inicializarFiltrosRegistro();

    cargarBalanceYGastos();

    //DOMContentLoaded:
    inicializarAutenticacionBalance();

    // Evento botón "+ Agregar Ingrediente" (en el modal de recetas)
    const btnAgregarIngrediente = document.getElementById("btnAgregarFilaIngrediente");
    if (btnAgregarIngrediente) {
        btnAgregarIngrediente.addEventListener("click", () => {
            agregarFilaIngrediente();
        });
    }

   // Evento envío de formulario Receta
    const formReceta = document.getElementById("formReceta");
    if (formReceta) {
        formReceta.addEventListener("submit", async (e) => {
            e.preventDefault();
            const nombre = document.getElementById("recetaNombre").value;
            const tipo = document.getElementById("recetaTipo").value;
            const rendimiento = document.getElementById("recetaRendimiento").value;

            // Llamamos a la función correcta unificada
            await guardarOActualizarReceta(nombre, tipo, rendimiento);

            formReceta.reset();
            document.getElementById("contenedorIngredientes").innerHTML = "";
            const modalEl = document.getElementById('modalReceta');
            const modal = bootstrap.Modal.getInstance(modalEl);
            if (modal) modal.hide();
        });
    }
});


// buscador de recetas
const buscadorRecetas = document.getElementById("buscadorRecetas");
if (buscadorRecetas) {
    buscadorRecetas.addEventListener("input", (e) => {
        const textoBusqueda = e.target.value.toLowerCase();
        const filas = document.querySelectorAll("#tabla-recetas tr");

        filas.forEach(fila => {
            const celdaNombre = fila.querySelector("td");
            if (celdaNombre) {
                const nombreReceta = celdaNombre.textContent.toLowerCase();
                if (nombreReceta.includes(textoBusqueda)) {
                    fila.style.display = "";
                } else {
                    fila.style.display = "none";
                }
            }
        });
    });
}

//buscador de stock de productos
const buscadorStock = document.getElementById("buscadorStock");
if (buscadorStock) {
    buscadorStock.addEventListener("input", (e) => {
        const textoBusqueda = e.target.value.toLowerCase();
        const filas = document.querySelectorAll("#tabla-stock tr");

        filas.forEach(fila => {
            const celdaNombre = fila.querySelector("td");
            if (celdaNombre) {
                const nombre = celdaNombre.textContent.toLowerCase();
                if (nombre.includes(textoBusqueda)) {
                    fila.style.display = "";
                } else {
                    fila.style.display = "none";
                }
            }
        });
    });
}

//buscador de precios
const buscadorPrecios = document.getElementById("buscadorPrecios");
if (buscadorPrecios) {
    buscadorPrecios.addEventListener("input", (e) => {
        const textoBusqueda = e.target.value.toLowerCase();
        const filas = document.querySelectorAll("#tabla-precios tr");

        filas.forEach(fila => {
            const celdaNombre = fila.querySelector("td");
            if (celdaNombre) {
                const nombre = celdaNombre.textContent.toLowerCase();
                if (nombre.includes(textoBusqueda)) {
                    fila.style.display = "";
                } else {
                    fila.style.display = "none";
                }
            }
        });
    });
}

//buscador de clientes
const buscadorClientes = document.getElementById("buscadorClientes");
if (buscadorClientes) {
    buscadorClientes.addEventListener("input", (e) => {
        const textoBusqueda = e.target.value.toLowerCase();
        const filas = document.querySelectorAll("#tabla-clientes tr");

        filas.forEach(fila => {
            const celdaNombre = fila.querySelector("td");
            if (celdaNombre) {
                const nombre = celdaNombre.textContent.toLowerCase();
                if (nombre.includes(textoBusqueda)) {
                    fila.style.display = "";
                } else {
                    fila.style.display = "none";
                }
            }
        });
    });
}