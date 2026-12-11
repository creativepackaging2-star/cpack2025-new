export interface ZohoAddressResolution {
    customerId: string;
    shippingAddressId?: string;
    billingAddressId?: string;
    placeOfSupply: string;
    isInterState: boolean;
}

/**
 * Resolves exact Zoho Books Contact ID, Shipping Address ID, and Billing Address ID.
 * Ensures both Bill To and Ship To are set to the destination address (Padra, Halol, etc.)
 * and never default to Gotri unless Gotri is explicitly the delivery location.
 */
export function resolveZohoAddress(
    isPackaging: boolean,
    customerName: string,
    deliveryAddress: string
): ZohoAddressResolution {
    const addr = (deliveryAddress || '').toLowerCase();

    if (isPackaging) {
        // Creative Packaging (Org 649079892)
        // 1. Padra / Village Luna
        if (addr.includes('padra') || addr.includes('luna')) {
            return {
                customerId: '687997000000079367', // BDR Pharmacueticals Pvt Ltd - PADRA -Baroda
                shippingAddressId: '687997000001536084', // VILLAGE LUNA, PADRA, VADODRA 391440
                billingAddressId: '687997000001536084', // VILLAGE LUNA, PADRA, VADODRA 391440
                placeOfSupply: 'GJ',
                isInterState: true,
            };
        }
        // 2. Halol / Tajpura / Vanseti
        if (addr.includes('halol') || addr.includes('tajpura') || addr.includes('vanseti')) {
            return {
                customerId: '687997000000079367', // BDR Pharmacueticals Pvt Ltd - PADRA -Baroda
                shippingAddressId: '687997000002002001', // Survey No. 51/1, Vanseti Village, Tajpura, Halol
                billingAddressId: '687997000002002001', // Survey No. 51/1, Vanseti Village, Tajpura, Halol
                placeOfSupply: 'GJ',
                isInterState: true,
            };
        }
        // 3. Vapi / Inject Care
        if (addr.includes('vapi') || addr.includes('inject care')) {
            return {
                customerId: '687997000000079367',
                shippingAddressId: '687997000003221001', // Vapi
                billingAddressId: '687997000003221001', // Vapi
                placeOfSupply: 'GJ',
                isInterState: true,
            };
        }
        // 4. Gotri / Lotus Plaza
        if (addr.includes('gotri') || addr.includes('lotus plaza')) {
            return {
                customerId: '687997000000079367',
                shippingAddressId: '687997000000079371', // Lotus Plaza, Gotri
                billingAddressId: '687997000000079371', // Lotus Plaza, Gotri
                placeOfSupply: 'GJ',
                isInterState: true,
            };
        }
        // 5. Boisar / Tarapur / Palghar / Maharashtra default
        if (addr.includes('boisar') || addr.includes('tarapur') || addr.includes('palghar') || addr.includes('maharashtra') || addr.includes('401506')) {
            return {
                customerId: '687997000000062001', // BDR PHARMACEUTICALS INTERNATIONAL PRIVATE LIMITED
                shippingAddressId: '687997000001903037', // Boisar
                billingAddressId: '687997000001903037',
                placeOfSupply: 'MH',
                isInterState: false,
            };
        }
        // General Gujarat / Baroda fallback -> Padra
        if (addr.includes('gujarat') || addr.includes('baroda') || addr.includes('vadodara')) {
            return {
                customerId: '687997000000079367',
                shippingAddressId: '687997000001536084', // Padra
                billingAddressId: '687997000001536084', // Padra
                placeOfSupply: 'GJ',
                isInterState: true,
            };
        }
        // Default BDR Packaging
        return {
            customerId: '687997000000062001',
            shippingAddressId: '687997000001903037',
            billingAddressId: '687997000001903037',
            placeOfSupply: 'MH',
            isInterState: false,
        };
    } else {
        // Creative Printers (Org 651108650) — strictly active Zoho contacts & owned address IDs
        // 1. Padamla / Sakarda / Udipura / 391350
        if (
            addr.includes('padam') ||
            addr.includes('sakarda') ||
            addr.includes('udipura') ||
            addr.includes('omkareshwar') ||
            addr.includes('391350') ||
            addr.includes('vishnubhai')
        ) {
            return {
                customerId: '874645000006296067', // BDR Pharmaceuticals International Private Limited - Padamla
                shippingAddressId: '874645000006296079',
                billingAddressId: '874645000006296079',
                placeOfSupply: 'GJ',
                isInterState: true,
            };
        }
        // 2. Halol / Tajpura / Vanseti / 389350
        if (addr.includes('halol') || addr.includes('tajpura') || addr.includes('vanseti') || addr.includes('389350')) {
            return {
                customerId: '874645000002907003', // BDR PHARMACEUTICALS INTERNATIONAL PVT. LTD-Halol- BARODA
                shippingAddressId: '874645000002907010', // Tajpura, Halol
                billingAddressId: '874645000002907010', // Tajpura, Halol
                placeOfSupply: 'GJ',
                isInterState: true,
            };
        }
        // 3. Vapi / Inject Care
        if (addr.includes('vapi') || addr.includes('inject care')) {
            return {
                customerId: '874645000002907003',
                shippingAddressId: '874645000002907048', // GIDC Vapi
                billingAddressId: '874645000002907048',
                placeOfSupply: 'GJ',
                isInterState: true,
            };
        }
        // 4. Manjusar / Savli / Bajaj Healthcare
        if (addr.includes('manjusar') || addr.includes('savli') || addr.includes('bajaj') || addr.includes('391775')) {
            return {
                customerId: '874645000002907003',
                shippingAddressId: '874645000005392181',
                billingAddressId: '874645000005392181',
                placeOfSupply: 'GJ',
                isInterState: true,
            };
        }
        // 5. Ankleshwar / Lyka Labs
        if (addr.includes('ankleshwar') || addr.includes('lyka') || addr.includes('393002')) {
            return {
                customerId: '874645000002907003',
                shippingAddressId: '874645000005392187',
                billingAddressId: '874645000005392187',
                placeOfSupply: 'GJ',
                isInterState: true,
            };
        }
        // 6. Kamla Lifesciences / Tarapur
        if (addr.includes('kamla')) {
            return {
                customerId: '874645000002907003',
                shippingAddressId: '874645000005392189',
                billingAddressId: '874645000005392189',
                placeOfSupply: 'MH',
                isInterState: false,
            };
        }
        // 7. Boisar / Tarapur / Samrudh
        if (addr.includes('boisar') || addr.includes('tarapur') || addr.includes('samrudh') || addr.includes('palghar') || addr.includes('401506')) {
            return {
                customerId: '874645000002907003',
                shippingAddressId: '874645000005392182',
                billingAddressId: '874645000005392182',
                placeOfSupply: 'MH',
                isInterState: false,
            };
        }
        // 8. Khandelwal / Thane / Mumbai / Maharashtra
        if (addr.includes('thane') || addr.includes('khandelwal')) {
            return {
                customerId: '874645000002907003',
                shippingAddressId: '874645000005392190',
                billingAddressId: '874645000005392190',
                placeOfSupply: 'MH',
                isInterState: false,
            };
        }
        if (addr.includes('mumbai') || addr.includes('maharashtra')) {
            return {
                customerId: '874645000002907003',
                shippingAddressId: '874645000005392177',
                billingAddressId: '874645000005392177',
                placeOfSupply: 'MH',
                isInterState: false,
            };
        }
        // 9. General Gujarat / Baroda / Vadodara / Padra fallback -> active Halol-Baroda contact
        if (addr.includes('gujarat') || addr.includes('baroda') || addr.includes('vadodara') || addr.includes('padra') || addr.includes('luna') || addr.includes('gotri')) {
            return {
                customerId: '874645000002907003',
                shippingAddressId: '874645000002907010',
                billingAddressId: '874645000002907010',
                placeOfSupply: 'GJ',
                isInterState: true,
            };
        }
        // Default Printers BDR (active Halol-Baroda contact)
        return {
            customerId: '874645000002907003',
            shippingAddressId: '874645000005392182',
            billingAddressId: '874645000005392182',
            placeOfSupply: 'MH',
            isInterState: false,
        };
    }
}

export async function findActiveZohoCustomerFallback(
    orgId: string,
    accessToken: string,
    customerName: string,
    deliveryAddress: string
): Promise<string | null> {
    try {
        const res = await fetch(
            `https://www.zohoapis.com/books/v3/contacts?organization_id=${orgId}&status=active&contact_type=customer&per_page=100`,
            { headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }, signal: AbortSignal.timeout(6000) }
        );
        const data = await res.json();
        const contacts: Array<{ contact_id?: string; contact_name?: string; status?: string }> = Array.isArray(data.contacts)
            ? data.contacts.filter((c: { status?: string }) => c.status === 'active')
            : [];
        if (contacts.length === 0) return null;

        const addrLow = (deliveryAddress || '').toLowerCase();
        const custLow = (customerName || '').toLowerCase();
        const isBdr = !custLow || custLow.includes('bdr');
        const pool = isBdr ? contacts.filter((c) => (c.contact_name || '').toLowerCase().includes('bdr')) : contacts;
        const candidates = pool.length > 0 ? pool : contacts;

        const isPadamla = addrLow.includes('padam') || addrLow.includes('sakarda') || addrLow.includes('391350');
        const isHalol = addrLow.includes('halol') || addrLow.includes('tajpura') || addrLow.includes('vanseti') || addrLow.includes('389350');
        const isPadra = addrLow.includes('padra') || addrLow.includes('luna') || addrLow.includes('391440');

        if (isPadamla) {
            const pMatch = candidates.find((c) => (c.contact_name || '').toLowerCase().includes('padam'));
            if (pMatch?.contact_id) return String(pMatch.contact_id);
        }
        if (isHalol) {
            const hMatch = candidates.find((c) => (c.contact_name || '').toLowerCase().includes('halol'));
            if (hMatch?.contact_id) return String(hMatch.contact_id);
        }
        if (isPadra) {
            const dMatch = candidates.find((c) => (c.contact_name || '').toLowerCase().includes('padra'));
            if (dMatch?.contact_id) return String(dMatch.contact_id);
        }

        return candidates[0]?.contact_id ? String(candidates[0].contact_id) : null;
    } catch {
        return null;
    }
}
