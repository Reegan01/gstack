/**
 * Offline UAE place tree: emirate → region → area.
 *
 * Prices attach to AREAS (communities, industrial areas) and to broader REGIONS / EMIRATES, never to
 * raw pins. Every pickup or drop-off — a Google place, a pin, or text from a client's or provider's
 * list — resolves to exactly one node here, so:
 *   • two routes between the same areas are the same route (no duplicates),
 *   • a rule like "Within Sharjah city" or "Dubai → Abu Dhabi city" covers every area inside it,
 *   • a provider's list can be checked for the areas it misses.
 * Places are constant; this file is the single source of truth and needs no network.
 */
import type { Emirate } from './catalog'
import { ZONES } from './catalog'
import type { LatLng, Loc, ZoneId } from './types'

export type NodeLevel = 'emirate' | 'region' | 'area'

export interface GeoNode {
  id: string
  name: string
  level: NodeLevel
  parent: string | null
  emirate: Emirate
  lat: number
  lng: number
  /** Other spellings seen in price lists */
  aliases: string[]
  /** Workshop / garage cluster: typical drop-off */
  hub?: boolean
}

// [id, name, aliases ('|' separated), lat, lng, hub]
type A = [string, string, string, number, number, 1?]

const REGIONS: { id: string; name: string; emirate: Emirate; aliases: string; areas: A[] }[] = [
  {
    id: 'dxb-urban', name: 'Dubai (city)', emirate: 'Dubai', aliases: 'dubai|dubai city|dxb',
    areas: [
      ['al-quoz', 'Al Quoz', 'al quoz industrial|quoz|al quoz 1|al quoz 2|al quoz 3|al quoz 4|alquoz', 25.135, 55.23, 1],
      ['al-barsha', 'Al Barsha', 'barsha|al barsha 1|al barsha 2|al barsha 3|mall of the emirates', 25.105, 55.195],
      ['barsha-heights', 'Barsha Heights (TECOM)', 'tecom|barsha heights', 25.098, 55.175],
      ['arjan', 'Arjan', 'al barsha south|arjan dubailand|miracle garden', 25.06, 55.245],
      ['jumeirah', 'Jumeirah', 'jumeirah 1|jumeirah 2|jumeirah 3|jumeira', 25.205, 55.245],
      ['umm-suqeim', 'Umm Suqeim', 'umm suqeim 1|umm suqeim 2|umm suqeim 3|burj al arab', 25.155, 55.21],
      ['al-safa', 'Al Safa', 'al safa 1|al safa 2|al wasl|city walk', 25.18, 55.235],
      ['satwa', 'Satwa', 'al satwa|al bada', 25.23, 55.27],
      ['business-bay', 'Business Bay', 'business bay dubai', 25.186, 55.268],
      ['downtown', 'Downtown Dubai', 'downtown|burj khalifa|dubai mall', 25.197, 55.274],
      ['difc', 'DIFC', 'trade centre|world trade centre|sheikh zayed road|szr|zabeel', 25.212, 55.282],
      ['al-karama', 'Al Karama', 'karama', 25.245, 55.305],
      ['oud-metha', 'Oud Metha', 'oud metha|healthcare city|umm hurair', 25.235, 55.315],
      ['bur-dubai', 'Bur Dubai', 'mankhool|al fahidi|al raffa|al hamriya dubai', 25.255, 55.295],
      ['al-jaddaf', 'Al Jaddaf', 'jaddaf|culture village', 25.22, 55.335],
      ['deira', 'Deira', 'deira city centre|al rigga|port saeed|naif|al muraqqabat|al ras|abu hail|hor al anz', 25.271, 55.32],
      ['al-garhoud', 'Al Garhoud', 'garhoud', 25.245, 55.345],
      ['dxb-airport', 'Dubai Airport (DXB)', 'dubai airport|dubai international airport|dxb airport|airport terminal 1|airport terminal 3', 25.253, 55.365],
      ['umm-ramool', 'Umm Ramool', 'umm ramool industrial|um ramool|umm ramoul', 25.232, 55.368, 1],
      ['festival-city', 'Dubai Festival City', 'festival city|dfc', 25.222, 55.355],
      ['creek-harbour', 'Dubai Creek Harbour', 'creek harbour|ras al khor wildlife', 25.2, 55.345],
      ['ras-al-khor', 'Ras Al Khor', 'ras al khor industrial|ras al khor 1|ras al khor 2|ras al khor 3|ras alkhor', 25.18, 55.36, 1],
      ['al-qusais', 'Al Qusais', 'qusais|al qusais industrial|qusais industrial', 25.28, 55.38, 1],
      ['al-nahda-dxb', 'Al Nahda (Dubai)', 'al nahda dubai|nahda dubai', 25.29, 55.37],
      ['al-twar', 'Al Twar', 'twar', 25.268, 55.385],
      ['muhaisnah', 'Muhaisnah', 'sonapur|muhaisnah 1|muhaisnah 2|al muhaisnah', 25.265, 55.415],
      ['al-mamzar', 'Al Mamzar', 'mamzar', 25.3, 55.345],
      ['rashidiya', 'Al Rashidiya', 'rashidiya', 25.23, 55.39],
      ['nad-al-hamar', 'Nad Al Hamar', 'nad al hammar', 25.205, 55.38],
      ['mirdif', 'Mirdif', 'mirdiff|mirdif city centre', 25.22, 55.42],
      ['al-mizhar', 'Al Mizhar', 'mizhar', 25.24, 55.425],
      ['al-warqa', 'Al Warqa', 'warqa|al warqaa|al warqa a', 25.19, 55.41],
      ['al-khawaneej', 'Al Khawaneej', 'khawaneej', 25.23, 55.48],
      ['international-city', 'International City', 'warsan|dragon mart|international city 1|international city 2', 25.165, 55.41],
      ['dso', 'Dubai Silicon Oasis', 'silicon oasis|dso', 25.12, 55.38],
      ['academic-city', 'Dubai Academic City', 'academic city', 25.12, 55.415],
      ['nad-al-sheba', 'Nad Al Sheba', 'nad al sheba 1|nad al sheba 2|nad al sheba 3|nad al sheba 4', 25.15, 55.335],
      ['meydan', 'Meydan', 'mbr city|mohammed bin rashid city|meydan city|sobha hartland', 25.165, 55.31],
      ['al-aweer', 'Al Aweer', 'aweer|al aweer auto market|aweer auto market|ras al khor auto market', 25.17, 55.555, 1],
      ['al-barari', 'Al Barari', 'barari|global village|dubailand', 25.1, 55.32],
      ['palm-jumeirah', 'Palm Jumeirah', 'palm|the palm|palm jumeira', 25.112, 55.138],
      ['dubai-marina', 'Dubai Marina', 'marina', 25.08, 55.14],
      ['jbr', 'JBR', 'jumeirah beach residence|bluewaters', 25.078, 55.133],
      ['jlt', 'JLT', 'jumeirah lake towers|jumeirah lakes towers', 25.07, 55.145],
      ['dic', 'Dubai Internet City (DIC)', 'dubai internet city|internet city|media city|dubai media city|dmc|al sufouh|knowledge village', 25.095, 55.158],
      ['greens', 'The Greens & Views', 'the greens|greens|the views|emirates living', 25.094, 55.172],
      ['emirates-hills', 'Emirates Hills', 'the lakes|montgomerie', 25.07, 55.17],
      ['springs', 'The Springs', 'springs|the springs', 25.058, 55.188],
      ['meadows', 'The Meadows', 'meadows|the meadows', 25.07, 55.162],
      ['jvc', 'JVC (Jumeirah Village Circle)', 'jumeirah village circle|jvc', 25.06, 55.21],
      ['jvt', 'JVT (Jumeirah Village Triangle)', 'jumeirah village triangle|jvt', 25.045, 55.19],
      ['sports-city', 'Dubai Sports City', 'sports city', 25.04, 55.22],
      ['motor-city', 'Motor City', 'dubai motor city|autodrome', 25.045, 55.24],
      ['studio-city', 'Dubai Studio City', 'studio city', 25.04, 55.25],
      ['arabian-ranches', 'Arabian Ranches', 'arabian ranches 1|arabian ranches 2|arabian ranches 3|ranches', 25.05, 55.27],
      ['damac-hills', 'DAMAC Hills', 'damac hills 1|akoya|damac hills one', 25.03, 55.25],
      ['mudon', 'Mudon', 'mudon|villanova|serena', 25.02, 55.27],
      ['town-square', 'Town Square', 'town square dubai|nshama', 24.99, 55.29],
      ['damac-hills-2', 'DAMAC Hills 2', 'damac hills two|akoya oxygen|dh2', 24.99, 55.36],
      ['al-qudra', 'Al Qudra', 'al qudra lake|al qudra lakes|qudra|qudra lake|love lake', 24.835, 55.365],
      ['production-city', 'Dubai Production City', 'impz|production city|dpc', 25.03, 55.19],
      ['al-furjan', 'Al Furjan', 'furjan', 25.03, 55.145],
      ['discovery-gardens', 'Discovery Gardens', 'discovery|jebel ali gardens|ibn battuta', 25.04, 55.145],
      ['green-community', 'Green Community', 'green community dip', 25.0, 55.155],
      ['dip', 'Dubai Investments Park (DIP)', 'dubai investment park|dubai investments park|dip|dip 1|dip 2|dip 1 & 2|dip 1 and 2|investment park', 24.985, 55.17, 1],
      ['jebel-ali', 'Jebel Ali', 'jebel ali village|jebel ali industrial|jebel ali industrial area', 25.0, 55.1, 1],
      ['jafza', 'Jebel Ali Free Zone (JAFZA)', 'jebel ali free zone|jafza|jebel ali port', 24.995, 55.06],
      ['expo-city', 'Expo City', 'expo|expo city dubai|expo 2020', 24.96, 55.15],
      ['dubai-south', 'Dubai South', 'al maktoum airport|dwc|dubai world central|dubai south', 24.9, 55.16],
    ],
  },
  { id: 'dxb-hatta', name: 'Hatta', emirate: 'Dubai', aliases: 'hatta', areas: [['hatta', 'Hatta', 'hatta town|hatta dam', 24.8, 56.12]] },
  {
    id: 'auh-city', name: 'Abu Dhabi (city & mainland)', emirate: 'Abu Dhabi', aliases: 'abu dhabi|abu dhabi city|abudhabi|auh|ad',
    areas: [
      ['ad-downtown', 'Abu Dhabi downtown', 'abu dhabi corniche|corniche|al markaziyah|hamdan street|electra|al khalidiyah|khalidiya', 24.476, 54.355],
      ['ad-zahiyah', 'Al Zahiyah (Tourist Club)', 'tourist club|al zahiyah|al zahiya', 24.495, 54.38],
      ['ad-bateen', 'Al Bateen', 'bateen|al manhal', 24.455, 54.335],
      ['ad-mushrif', 'Al Mushrif', 'mushrif|al karamah|al nahyan', 24.445, 54.385],
      ['ad-reem', 'Al Reem Island', 'reem island|reem|al maryah island|maryah', 24.5, 54.405],
      ['ad-saadiyat', 'Saadiyat Island', 'saadiyat', 24.54, 54.43],
      ['ad-yas', 'Yas Island', 'yas', 24.49, 54.605],
      ['ad-raha', 'Al Raha Beach', 'al raha|raha beach|al bandar|al muneera', 24.445, 54.595],
      ['ad-btb', 'Between the Bridges', 'al maqtaa|bain al jessrain|between two bridges', 24.41, 54.5],
      ['ad-airport', 'Abu Dhabi Airport (AUH)', 'abu dhabi airport|abu dhabi international airport|zayed international airport', 24.44, 54.65],
      ['ad-masdar', 'Masdar City', 'masdar', 24.43, 54.62],
      ['ad-khalifa-city', 'Khalifa City', 'khalifa city a|khalifa city', 24.42, 54.58],
      ['ad-shakhbout', 'Shakhbout City', 'khalifa city b|shakhbout', 24.37, 54.63],
      ['ad-mbz', 'Mohammed Bin Zayed City', 'mbz city|mbz|mohamed bin zayed city', 24.34, 54.54],
      ['ad-mussafah', 'Mussafah', 'mussafah industrial|musaffah|m sectors|mussafah shabiya', 24.35, 54.5, 1],
      ['ad-icad', 'ICAD Mussafah', 'icad|industrial city of abu dhabi|icad 1|icad 2', 24.33, 54.48, 1],
      ['ad-baniyas', 'Bani Yas', 'baniyas|bani yas', 24.31, 54.63],
      ['ad-wathba', 'Al Wathba', 'wathba', 24.26, 54.63],
      ['ad-falah', 'Al Falah', 'al falah city', 24.44, 54.72],
      ['ad-shamkha', 'Al Shamkha', 'shamkha', 24.38, 54.71],
      ['ad-shahama', 'Al Shahama', 'shahama', 24.53, 54.68],
      ['ad-rahba', 'Al Rahba', 'rahba', 24.61, 54.7],
      ['ad-samha', 'Al Samha', 'samha', 24.68, 54.73],
      ['ad-kizad', 'KIZAD / Khalifa Port', 'kizad|khalifa port|taweelah', 24.79, 54.7],
      ['ad-ghantoot', 'Ghantoot', 'ghantoot|ghantout', 24.87, 54.83],
    ],
  },
  {
    id: 'auh-alain', name: 'Al Ain', emirate: 'Abu Dhabi', aliases: 'al ain|alain|al ain city',
    areas: [
      ['aa-city', 'Al Ain city', 'al ain centre|al ain town|al jimi|al mutawaa', 24.207, 55.745],
      ['aa-sanaiya', 'Al Ain Industrial (Sanaiya)', 'al ain industrial|sanaiya|al ain sanaiya', 24.195, 55.7, 1],
      ['aa-hili', 'Hili', 'al hili', 24.27, 55.78],
      ['aa-sweihan', 'Sweihan', 'swaihan', 24.465, 55.335],
      ['aa-faqa', 'Al Faqa', 'faqa', 24.71, 55.62],
    ],
  },
  {
    id: 'auh-dhafra', name: 'Al Dhafra (western region)', emirate: 'Abu Dhabi', aliases: 'al dhafra|western region|al gharbia|gharbia',
    areas: [
      ['df-mirfa', 'Mirfa', 'al mirfa', 24.1, 53.44],
      ['df-madinat-zayed', 'Madinat Zayed', 'madinat zayed', 23.68, 53.7],
      ['df-liwa', 'Liwa', 'liwa oasis|mezairaa', 23.12, 53.77],
      ['df-ghayathi', 'Ghayathi', 'ghayathi', 23.84, 52.81],
      ['df-ruwais', 'Ruwais', 'al ruwais', 24.11, 52.73],
      ['df-sila', 'Sila', 'al sila', 24.05, 51.75],
      ['df-ghuwaifat', 'Ghuwaifat border', 'ghuwaifat|ghweifat', 24.2, 51.59],
    ],
  },
  {
    id: 'shj-city', name: 'Sharjah (city)', emirate: 'Sharjah', aliases: 'sharjah|sharjah city|shj',
    areas: [
      ['shj-majaz', 'Al Majaz', 'majaz|buhaira|al buhaira corniche|al qasba', 25.325, 55.385],
      ['shj-qasimia', 'Al Qasimia', 'qasimia|abu shagara|al nud', 25.345, 55.395],
      ['shj-rolla', 'Rolla', 'al ghuwair|rolla square|al mareija', 25.36, 55.39],
      ['shj-khan', 'Al Khan', 'khan|al mamzar sharjah', 25.325, 55.36],
      ['shj-nahda', 'Al Nahda (Sharjah)', 'al nahda sharjah|nahda sharjah', 25.3, 55.375],
      ['shj-taawun', 'Al Taawun', 'taawun|al taawun', 25.315, 55.37],
      ['shj-industrial', 'Sharjah Industrial Area', 'sharjah industrial|industrial area|industrial area 1|industrial area 2|industrial area 3|industrial area 4|industrial area 5|industrial area 6|industrial area 10|industrial area 13|industrial area 15|industrial area 18', 25.31, 55.41, 1],
      ['shj-muwaileh', 'Muwaileh', 'muwailih|muwaileh commercial', 25.3, 55.46],
      ['shj-university', 'University City', 'university city sharjah|aus', 25.29, 55.48],
      ['shj-airport', 'Sharjah Airport', 'sharjah airport|sharjah international airport|saif zone', 25.33, 55.517],
      ['shj-sajaa', 'Al Sajaa Industrial', 'sajaa|al saja|saja industrial', 25.33, 55.65, 1],
      ['shj-hamriyah', 'Al Hamriyah (Sharjah)', 'hamriyah free zone|hamriyah', 25.48, 55.51],
    ],
  },
  {
    id: 'shj-central', name: 'Sharjah central', emirate: 'Sharjah', aliases: 'sharjah central|central region',
    areas: [
      ['shj-dhaid', 'Al Dhaid', 'dhaid|al dhaid', 25.29, 55.88],
      ['shj-mleiha', 'Mleiha', 'mleiha|maleha', 25.13, 55.88],
      ['shj-madam', 'Madam', 'al madam', 24.98, 55.78],
    ],
  },
  {
    id: 'shj-east', name: 'Sharjah east coast', emirate: 'Sharjah', aliases: 'sharjah east coast',
    areas: [
      ['shj-khorfakkan', 'Khor Fakkan', 'khorfakkan|khor fakan', 25.34, 56.35],
      ['shj-kalba', 'Kalba', 'kalba', 25.07, 56.35],
      ['shj-dibba-hisn', 'Dibba Al Hisn', 'dibba al hisn', 25.62, 56.27],
    ],
  },
  {
    id: 'ajm-city', name: 'Ajman (city)', emirate: 'Ajman', aliases: 'ajman|ajman city|ajm',
    areas: [
      ['ajm-centre', 'Ajman city centre', 'ajman downtown|al nuaimiya|nuaimiya|al rashidiya ajman|ajman corniche', 25.405, 55.445],
      ['ajm-industrial', 'Ajman Industrial Area', 'ajman industrial|ajman industrial 1|ajman industrial 2|al jurf industrial', 25.38, 55.475, 1],
      ['ajm-jurf', 'Al Jurf', 'jurf', 25.42, 55.51],
      ['ajm-hamidiya', 'Al Hamidiya', 'hamidiya', 25.4, 55.5],
      ['ajm-zorah', 'Al Zorah', 'zorah', 25.43, 55.48],
      ['ajm-helio', 'Al Helio', 'helio|al hilyu', 25.37, 55.56],
    ],
  },
  {
    id: 'ajm-inland', name: 'Ajman inland', emirate: 'Ajman', aliases: '',
    areas: [
      ['ajm-masfout', 'Masfout', 'masfout|musfut', 24.82, 56.1],
      ['ajm-manama', 'Manama (Ajman)', 'manama ajman', 25.33, 55.99],
    ],
  },
  {
    id: 'uaq', name: 'Umm Al Quwain', emirate: 'Umm Al Quwain', aliases: 'umm al quwain|uaq|umm al qaiwain|umm al quwain uaq',
    areas: [
      ['uaq-city', 'Umm Al Quwain city', 'uaq city|old town uaq', 25.565, 55.555],
      ['uaq-salamah', 'Al Salamah', 'salamah', 25.5, 55.58],
      ['uaq-industrial', 'UAQ Industrial Area', 'uaq industrial|umm al quwain industrial|al raudah', 25.51, 55.64, 1],
      ['uaq-falaj', 'Falaj Al Mualla', 'falaj al mualla', 25.39, 55.86],
    ],
  },
  {
    id: 'rak-city', name: 'Ras Al Khaimah (city)', emirate: 'Ras Al Khaimah', aliases: 'ras al khaimah|rak|rak city|ras al khaima',
    areas: [
      ['rak-nakheel', 'RAK city (Al Nakheel)', 'al nakheel|ras al khaimah city|old ras al khaimah|al dhait|julphar', 25.79, 55.945],
      ['rak-industrial', 'RAK Industrial (Al Hulaila)', 'al hulaila|hulaila|rakez|rak industrial', 25.73, 55.86, 1],
      ['rak-hamra', 'Al Hamra Village', 'al hamra|hamra', 25.69, 55.785],
      ['rak-marjan', 'Al Marjan Island', 'marjan island|marjan', 25.67, 55.74],
      ['rak-khuzam', 'Khuzam', 'khuzam|al mamourah', 25.77, 55.96],
    ],
  },
  {
    id: 'rak-north', name: 'RAK north', emirate: 'Ras Al Khaimah', aliases: '',
    areas: [
      ['rak-rams', 'Rams', 'al rams', 25.88, 56.03],
      ['rak-jais', 'Jebel Jais', 'jais', 25.94, 56.13],
      ['rak-shaam', "Sha'am", 'shaam|sha am', 26.02, 56.09],
    ],
  },
  {
    id: 'rak-south', name: 'RAK south', emirate: 'Ras Al Khaimah', aliases: '',
    areas: [['rak-ghail', 'Al Ghail Industrial', 'al ghail|ghail', 25.43, 55.99, 1]],
  },
  {
    id: 'fuj-city', name: 'Fujairah (city & coast)', emirate: 'Fujairah', aliases: 'fujairah|fujairah city|fuj',
    areas: [
      ['fuj-centre', 'Fujairah city', 'fujairah town|fujairah corniche', 25.125, 56.33],
      ['fuj-port', 'Fujairah Port', 'port of fujairah|fujairah free zone', 25.17, 56.36],
      ['fuj-industrial', 'Fujairah Industrial (Sakamkam)', 'sakamkam|fujairah industrial', 25.15, 56.32, 1],
      ['fuj-qidfa', 'Qidfa', 'qidfa|al aqah|aqah', 25.35, 56.36],
      ['fuj-masafi', 'Masafi', 'masafi', 25.3, 56.165],
    ],
  },
  {
    id: 'fuj-north', name: 'Fujairah north', emirate: 'Fujairah', aliases: '',
    areas: [
      ['fuj-dibba', 'Dibba Al Fujairah', 'dibba|dibba fujairah', 25.59, 56.26],
      ['fuj-bidiyah', 'Al Bidiyah', 'bidiyah|bidya', 25.44, 56.35],
    ],
  },
]

const EMIRATE_ALIASES: Record<Emirate, string> = {
  Dubai: 'emirate of dubai',
  'Abu Dhabi': 'emirate of abu dhabi|abu dhabi emirate',
  Sharjah: 'emirate of sharjah|sharjah emirate',
  Ajman: 'emirate of ajman',
  'Umm Al Quwain': 'emirate of umm al quwain',
  'Ras Al Khaimah': 'emirate of ras al khaimah',
  Fujairah: 'emirate of fujairah',
}

const split = (s: string) => s.split('|').map((x) => x.trim()).filter(Boolean)
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

function build(): GeoNode[] {
  const out: GeoNode[] = []
  const byEm = new Map<Emirate, GeoNode[]>()
  for (const r of REGIONS) {
    const areas: GeoNode[] = r.areas.map(([id, name, al, lat, lng, hub]) => ({
      id, name, level: 'area', parent: r.id, emirate: r.emirate, lat, lng, aliases: split(al), ...(hub ? { hub: true } : {}),
    }))
    // A region's point is its main area (first listed) for city regions, else the centre of its areas.
    const reg: GeoNode = {
      id: r.id, name: r.name, level: 'region', parent: `em:${r.emirate}`, emirate: r.emirate,
      lat: r.areas.length > 3 ? areas[0].lat : mean(areas.map((a) => a.lat)), lng: r.areas.length > 3 ? areas[0].lng : mean(areas.map((a) => a.lng)),
      aliases: split(r.aliases),
    }
    out.push(reg, ...areas)
    byEm.set(r.emirate, [...(byEm.get(r.emirate) ?? []), reg])
  }
  for (const [em, regs] of byEm) {
    out.push({ id: `em:${em}`, name: `${em} (whole emirate)`, level: 'emirate', parent: null, emirate: em, lat: regs[0].lat, lng: regs[0].lng, aliases: split(EMIRATE_ALIASES[em]) })
  }
  return out
}

export const NODES: GeoNode[] = build()
export const NODE: Record<string, GeoNode> = Object.fromEntries(NODES.map((n) => [n.id, n]))
export const AREAS = NODES.filter((n) => n.level === 'area')
export const REGION_NODES = NODES.filter((n) => n.level === 'region')
export const EMIRATE_NODES = NODES.filter((n) => n.level === 'emirate')

export const DEPTH: Record<NodeLevel, number> = { emirate: 1, region: 2, area: 3 }

/** The node and everything above it: area → region → emirate. */
export function lineage(id: string): string[] {
  const out: string[] = []
  for (let n: GeoNode | undefined = NODE[id]; n; n = n.parent ? NODE[n.parent] : undefined) out.push(n.id)
  return out
}
export const within = (child: string, parent: string) => lineage(child).includes(parent)
export const regionOf = (id: string) => lineage(id).find((x) => NODE[x].level === 'region') ?? id

/** "Al Barsha · Dubai", "Sharjah east coast · Sharjah", "Ajman (whole emirate)". */
export function nodeLabel(id: string, short = false): string {
  const n = NODE[id]
  if (!n) return id
  if (n.level === 'emirate' || short) return n.name
  return `${n.name} · ${n.emirate}`
}

/* ---------- Pins → areas ---------- */

const R = 6371
function km(a: LatLng, b: LatLng) {
  const rad = Math.PI / 180
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Beyond this distance from every area centre a pin is priced at its region, not a named area. */
const SNAP_KM = { city: 6, rural: 18 }
const snapCache = new Map<string, { node: string; area: string; km: number }>()

/**
 * The pricing node of a point: the nearest area (Voronoi on area centres). Far from any named
 * area (desert, highway), the point belongs to that area's region instead.
 */
export function snap(p: LatLng): { node: string; area: string; km: number } {
  const key = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`
  const hit = snapCache.get(key)
  if (hit) return hit
  let best = AREAS[0]
  let d = Infinity
  for (const a of AREAS) {
    const k = km(p, a)
    if (k < d) {
      d = k
      best = a
    }
  }
  const reg = NODE[best.parent!]
  const urban = REGIONS.find((r) => r.id === reg.id)!.areas.length > 3
  const res = { node: d <= (urban ? SNAP_KM.city : SNAP_KM.rural) ? best.id : reg.id, area: best.id, km: d }
  if (snapCache.size > 5000) snapCache.clear()
  snapCache.set(key, res)
  return res
}

/** Pricing node of a location: its stored node, or the snapped one. */
export const nodeOf = (l: LatLng & { node?: string }) => (l.node && NODE[l.node] ? l.node : snap(l).node)

function nearestZoneIn(n: GeoNode): ZoneId {
  const em: Record<string, Emirate> = { DXC: 'Dubai', DXS: 'Dubai', SHJ: 'Sharjah', AJU: 'Ajman', RAK: 'Ras Al Khaimah', FUJ: 'Fujairah', AUH: 'Abu Dhabi', MUS: 'Abu Dhabi', AAN: 'Abu Dhabi', DHF: 'Abu Dhabi' }
  const pool = ZONES.filter((z) => em[z.id] === n.emirate || (n.emirate === 'Umm Al Quwain' && z.id === 'AJU'))
  return (pool.length ? pool : ZONES).reduce((a, b) => (km(n, b) < km(n, a) ? b : a)).id
}

/** A node as a studio location (its centre), tagged with the node. */
export function nodeLoc(id: string): Loc {
  const n = NODE[id]
  return { id: n.id, name: n.name, area: n.emirate, zone: nearestZoneIn(n), lat: n.lat, lng: n.lng, node: n.id }
}
export const AREA_LOCS: Loc[] = AREAS.map((a) => nodeLoc(a.id))

/* ---------- Text → node ---------- */

export const normText = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’`]/g, '')
    .replace(/&/g, ' & ')
    .replace(/[^a-z0-9&]+/g, ' ')
    .replace(/\b(el|al-)\b/g, 'al')
    .replace(/\s+/g, ' ')
    .trim()

/** Every spelling → node; city-region names win over emirate names ("Sharjah" = the city). */
const INDEX: Map<string, string> = (() => {
  const m = new Map<string, string>()
  const put = (k: string, id: string) => {
    const t = normText(k)
    if (t && !m.has(t)) m.set(t, id)
  }
  for (const lvl of ['area', 'region', 'emirate'] as NodeLevel[])
    for (const n of NODES.filter((x) => x.level === lvl)) {
      put(n.name, n.id)
      put(n.name.replace(/\s*\(.*?\)\s*/g, ' '), n.id)
      for (const a of n.aliases) put(a, n.id)
    }
  return m
})()
const KEYS = [...INDEX.keys()].sort((a, b) => b.length - a.length)

export type MatchHow = 'exact' | 'partial' | 'none'
export interface Resolution {
  node: string | null
  how: MatchHow
  /** The wording read as a broad place (an emirate name read as its main city) */
  assumed?: string
  /** Words left over, kept as a note ("Passing", "from Al Qudra Lake") */
  note?: string
  score: number
}

/** Emirate names standing alone are read as the main city; say so, because "Abu Dhabi" may mean Ruwais. */
const ASSUMED: Record<string, string> = {
  'dxb-urban': 'Read as Dubai city (not Hatta)',
  'auh-city': 'Read as Abu Dhabi city & mainland (not Al Ain or Al Dhafra)',
  'shj-city': 'Read as Sharjah city (not Al Dhaid, Khor Fakkan or Kalba)',
  'ajm-city': 'Read as Ajman city (not Masfout)',
  'rak-city': 'Read as RAK city',
  'fuj-city': 'Read as Fujairah city & coast (not Dibba)',
}

/** Finds the node a piece of text names: exact spelling, then without brackets / slashes, then the longest place name inside it. */
export function resolvePlace(text: string): Resolution {
  const raw = text.trim()
  if (!raw) return { node: null, how: 'none', score: 0 }
  const tryExact = (s: string): string | null => INDEX.get(normText(s)) ?? null
  const done = (node: string, how: MatchHow, score: number, note?: string): Resolution => ({
    node, how, score, ...(note ? { note } : {}), ...(ASSUMED[node] ? { assumed: ASSUMED[node] } : {}),
  })
  const ex = tryExact(raw)
  if (ex) return done(ex, 'exact', 3)
  // "JVC (Jumeirah Village Circle)", "Deira (from Al Qudra Lake)"
  const paren = raw.match(/^(.*?)\s*\((.*?)\)\s*(.*)$/)
  if (paren) {
    const outer = `${paren[1]} ${paren[3]}`.trim()
    const o = tryExact(outer)
    const inner = tryExact(paren[2])
    if (o) return done(o, 'exact', 2.9, inner === o ? undefined : paren[2])
    // Only the bracket names a place; the words outside are kept as a note.
    if (inner) return outer ? done(inner, 'partial', 1.2, outer) : done(inner, 'exact', 2.5)
  }
  // "DAMAC Hills 1 / DAMAC Hills", "Al Qudra / Al Qudra Lake"
  if (/[/,]/.test(raw)) {
    const parts = raw.split(/[/,]/).map((x) => x.trim()).filter(Boolean)
    const hits = parts.map(tryExact).filter(Boolean) as string[]
    if (hits.length === parts.length && hits.every((h) => h === hits[0])) return done(hits[0], 'exact', 2.8)
    if (hits.length) return done(hits[0], 'partial', 2, parts.filter((p) => !tryExact(p)).join(', ') || undefined)
  }
  // Longest known name inside the text, on word boundaries: "Al Barsha Passing" → Al Barsha.
  const t = ` ${normText(raw)} `
  for (const k of KEYS) {
    if (k.length < 3) continue
    const i = t.indexOf(` ${k} `)
    if (i >= 0) {
      const rest = (t.slice(0, i) + t.slice(i + k.length + 2)).trim()
      const cover = k.length / normText(raw).length
      return done(INDEX.get(k)!, 'partial', 1 + cover, rest || undefined)
    }
  }
  return { node: null, how: 'none', score: 0 }
}

/** Places the picker offers for a search: areas first, then regions and emirates. */
export function searchNodes(q: string, limit = 12, levels: NodeLevel[] = ['area', 'region', 'emirate']): GeoNode[] {
  const t = normText(q)
  const pool = NODES.filter((n) => levels.includes(n.level))
  if (!t) return pool.slice(0, limit)
  const score = (n: GeoNode) => {
    const names = [n.name, ...n.aliases].map(normText)
    if (names.some((x) => x === t)) return 5
    if (names.some((x) => x.startsWith(t))) return 4
    if (names.some((x) => x.split(' ').some((w) => w.startsWith(t)))) return 3
    if (names.some((x) => x.includes(t))) return 2
    return normText(`${n.emirate}`).includes(t) ? 1 : 0
  }
  return pool
    .map((n) => [n, score(n) + (n.level === 'area' ? 0.2 : n.level === 'region' ? 0.1 : 0)] as const)
    .filter(([, s]) => s >= 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([n]) => n)
}

/**
 * Identity of a route for duplicate checks: its two pricing places (either direction) plus vehicle
 * class and service. Two pins in the same area, or the same trip entered backwards, are one route.
 */
export function pairKey(a: LatLng & { node?: string }, b: LatLng & { node?: string }, ...extra: string[]): string {
  const x = nodeOf(a)
  const y = nodeOf(b)
  return [x < y ? `${x}|${y}` : `${y}|${x}`, ...extra].join('|')
}
export const pairLabelOf = (a: LatLng & { node?: string }, b: LatLng & { node?: string }) => `${nodeLabel(nodeOf(a), true)} ↔ ${nodeLabel(nodeOf(b), true)}`
