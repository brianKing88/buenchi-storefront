const MEDUSA_BACKEND_URL = "https://api.buenchi.mx"
const PUBLISHABLE_KEY =
  "pk_f0d59853f920169416d864cce9ea346d925bf2dadb426cd38f13b3efe9fe1c00"

let activeRegionId = null
let catalogVariants = []

const headers = {
  "Content-Type": "application/json",
  "x-publishable-api-key": PUBLISHABLE_KEY,
}

function formatMXN(amount) {
  if (typeof amount !== "number") return "Consultar precio"
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
  }).format(amount)
}

async function loadCatalog() {
  const statusEl = document.getElementById("api-status")
  const gridEl = document.getElementById("product-grid")
  const selectEl = document.getElementById("product-select")

  try {
    const regRes = await fetch(`${MEDUSA_BACKEND_URL}/store/regions`, { headers })
    if (!regRes.ok) throw new Error(`HTTP ${regRes.status}`)
    const regData = await regRes.json()
    const mxRegion =
      regData.regions?.find((r) => r.currency_code?.toLowerCase() === "mxn") ||
      regData.regions?.[0]

    if (!mxRegion) throw new Error("No hay regiones configuradas en Medusa")
    activeRegionId = mxRegion.id

    const prodRes = await fetch(
      `${MEDUSA_BACKEND_URL}/store/products?region_id=${encodeURIComponent(
        activeRegionId
      )}&fields=*variants.calculated_price`,
      { headers }
    )
    if (!prodRes.ok) throw new Error(`HTTP ${prodRes.status}`)
    const prodData = await prodRes.json()
    const products = prodData.products || []

    statusEl.textContent = `Conectado a api.buenchi.mx · Región: ${mxRegion.name} (${mxRegion.currency_code.toUpperCase()})`

    gridEl.innerHTML = ""
    selectEl.innerHTML = ""
    catalogVariants = []

    products.forEach((product) => {
      const variant = product.variants?.[0]
      if (!variant) return
      const priceObj = variant.calculated_price
      const amount = priceObj?.calculated_amount
      const imageUrl = product.thumbnail || product.images?.[0]?.url || ""

      catalogVariants.push({
        variantId: variant.id,
        title: product.title,
        amount,
      })

      const option = document.createElement("option")
      option.value = variant.id
      option.textContent = `${product.title} — ${formatMXN(amount)}`
      selectEl.appendChild(option)

      const card = document.createElement("article")
      card.className = "product-card"
      card.innerHTML = `
        <div class="product-media">
          ${
            imageUrl
              ? `<img src="${imageUrl}" alt="${product.title}" loading="lazy" />`
              : `<span class="product-placeholder">✦ BuenChi</span>`
          }
        </div>
        <div class="product-body">
          <h3>${product.title}</h3>
          <div class="product-price">${formatMXN(amount)}</div>
          <p class="product-desc">${
            product.description ||
            "Incluye cálculo astronómico BaZi personalizado en PDF + pulsera de cristal natural."
          }</p>
          <button type="button" class="btn btn-primary select-pkg-btn" data-variant="${
            variant.id
          }">
            Elegir este paquete
          </button>
        </div>
      `
      gridEl.appendChild(card)
    })

    document.querySelectorAll(".select-pkg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-variant")
        selectEl.value = id
        updateSelectedSummary()
        document.getElementById("pedido").scrollIntoView({ behavior: "smooth" })
      })
    })

    selectEl.addEventListener("change", updateSelectedSummary)
    updateSelectedSummary()
  } catch (err) {
    statusEl.textContent = `No se pudo cargar el catálogo (${err.message}).`
    selectEl.innerHTML = `<option value="">Error al cargar paquetes</option>`
  }
}

function updateSelectedSummary() {
  const selectEl = document.getElementById("product-select")
  const summaryEl = document.getElementById("selected-summary")
  const found = catalogVariants.find((v) => v.variantId === selectEl.value)
  if (!found) return
  summaryEl.innerHTML = `<strong>Paquete elegido:</strong> ${found.title}<br /><strong>Total:</strong> ${formatMXN(
    found.amount
  )} (MXN)`
}

document.getElementById("bazi-form").addEventListener("submit", async (e) => {
  e.preventDefault()
  const btn = document.getElementById("submit-btn")
  const resultEl = document.getElementById("form-result")
  const formData = new FormData(e.target)

  const variantId = formData.get("variantId")
  if (!variantId || !activeRegionId) return

  btn.disabled = true
  btn.textContent = "Guardando pedido en Medusa…"
  resultEl.hidden = true
  resultEl.className = "form-result"

  const fullName = String(formData.get("name") || "").trim()
  const nameParts = fullName.split(/\s+/)
  const firstName = nameParts[0] || fullName
  const lastName = nameParts.slice(1).join(" ") || "-"

  const metadata = {
    customer_name: fullName,
    whatsapp: String(formData.get("whatsapp") || "").trim(),
    birth_date: formData.get("birthDate"),
    birth_time: String(formData.get("birthTime") || "").trim(),
    birth_city: String(formData.get("birthCity") || "").trim(),
    gender: formData.get("gender"),
  }

  const shippingAddress = {
    first_name: firstName,
    last_name: lastName,
    address_1: String(formData.get("street") || "").trim(),
    address_2: `Col. ${String(formData.get("colonia") || "").trim()}`,
    city: String(formData.get("shipCity") || "").trim(),
    province: String(formData.get("shipState") || "").trim(),
    postal_code: String(formData.get("postalCode") || "").trim(),
    country_code: "mx",
    phone: metadata.whatsapp,
  }

  try {
    const cartRes = await fetch(`${MEDUSA_BACKEND_URL}/store/carts`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        region_id: activeRegionId,
        email: String(formData.get("email") || "").trim(),
        shipping_address: shippingAddress,
        metadata,
      }),
    })
    if (!cartRes.ok) throw new Error(`Error al crear carrito (${cartRes.status})`)
    const { cart } = await cartRes.json()

    const itemRes = await fetch(
      `${MEDUSA_BACKEND_URL}/store/carts/${cart.id}/line-items`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          variant_id: variantId,
          quantity: 1,
          metadata,
        }),
      }
    )
    if (!itemRes.ok) throw new Error(`Error al agregar paquete (${itemRes.status})`)

    const selectedPkg = catalogVariants.find((v) => v.variantId === variantId)
    const waText = encodeURIComponent(
      `Hola BuenChi, acabo de registrar mi pedido:\n` +
        `• Carrito: ${cart.id}\n` +
        `• Paquete: ${selectedPkg?.title || ""} (${formatMXN(selectedPkg?.amount)})\n` +
        `• Nombre: ${fullName}\n` +
        `• Nacimiento: ${metadata.birth_date} ${metadata.birth_time} (${metadata.birth_city})\n` +
        `• Envío: ${shippingAddress.address_1}, ${shippingAddress.address_2}, CP ${shippingAddress.postal_code}, ${shippingAddress.city}, ${shippingAddress.province}`
    )

    resultEl.hidden = false
    resultEl.innerHTML = `
      <strong>¡Pedido y dirección guardados en Medusa!</strong><br />
      ID de carrito: <code>${cart.id}</code><br />
      Envío a: ${shippingAddress.address_1}, ${shippingAddress.address_2}, CP ${shippingAddress.postal_code}<br /><br />
      <a href="https://wa.me/?text=${waText}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm-outline">
        Confirmar por WhatsApp ahora
      </a>
    `
  } catch (err) {
    resultEl.hidden = false
    resultEl.className = "form-result error"
    resultEl.textContent = `No se pudo guardar el pedido: ${err.message}`
  } finally {
    btn.disabled = false
    btn.textContent = "Confirmar pedido y guardar mis datos"
  }
})

loadCatalog()
