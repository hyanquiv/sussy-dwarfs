export const TOOLS = ['pickaxe', 'lantern', 'cart'];

export const TOOL_NAMES = {
  pickaxe: 'Pico',
  lantern: 'Linterna',
  cart: 'Vagoneta',
};

export const ROLE_INFO = {
  miner: {
    name: 'Minero',
    badge: 'Equipo Minero',
    color: '#38bdf8',
    goal: 'Construye un túnel continuo desde la escalera hasta el tesoro de oro antes de que se acaben las cartas.',
  },
  saboteador: {
    name: 'Saboteador',
    badge: 'Saboteador',
    color: '#ef4444',
    goal: 'Impide que los mineros lleguen al oro usando callejones sin salida, derrumbamientos y sabotajes hasta agotar el mazo.',
  },
  selfish: {
    name: 'Enano Egoísta',
    badge: 'Chaqueta Roja',
    color: '#f97316',
    goal: '¡Solo ganas (4 pepitas, nadie más recibe) si TÚ colocas la carta que conecta el tesoro! Si otro conecta, quedas fuera del reparto.',
  },
};

export const GOAL_NAMES = {
  0: 'Meta Superior',
  1: 'Meta Central',
  2: 'Meta Inferior',
};

export function describeCard(card) {
  if (!card) return { title: '', desc: '', hint: '' };

  if (card.kind === 'path') {
    if (card.connected) {
      return {
        title: 'Túnel Abierto',
        desc: 'Colócalo adyacente a un túnel conectado al inicio. Todos los lados deben encajar (túnel con túnel, roca con roca).',
        hint: 'Pulsa R o clic derecho para rotar 180°.',
      };
    }
    return {
      title: 'Callejón sin Salida',
      desc: 'Bloquea el avance del túnel en el centro. Ideal para frenar el camino hacia el oro.',
      hint: 'Pulsa R o clic derecho para rotar 180°.',
    };
  }

  if (card.actionType === 'sabotage') {
    const toolName = TOOL_NAMES[card.tool];
    return {
      title: `Sabotaje: ${toolName}`,
      desc: `Coloca esta carta frente a cualquier jugador para romper su ${toolName.toLowerCase()}. Mientras tenga una herramienta rota, NO podrá colocar cartas de camino.`,
      hint: 'Haz clic en un jugador iluminado en rojo.',
    };
  }

  if (card.actionType === 'repair') {
    if (card.tools.length === 1) {
      const toolName = TOOL_NAMES[card.tools[0]];
      return {
        title: `Reparar ${toolName}`,
        desc: `Elimina una carta de ${toolName.toLowerCase()} rota de tu zona o la de otro jugador.`,
        hint: 'Haz clic en un jugador iluminado en verde.',
      };
    }
    const [t1, t2] = card.tools.map((t) => TOOL_NAMES[t]);
    return {
      title: `Reparación Doble (${t1} / ${t2})`,
      desc: `Repara UNA sola herramienta rota (${t1.toLowerCase()} o ${t2.toLowerCase()}) de cualquier jugador.`,
      hint: 'Haz clic en un jugador iluminado en verde.',
    };
  }

  if (card.actionType === 'rockfall') {
    return {
      title: 'Derrumbamiento',
      desc: 'Destruye y retira cualquier carta de camino ya colocada en el tablero (excepto la carta de inicio y las 3 metas).',
      hint: 'Haz clic en una carta de camino resaltada en rojo en el tablero.',
    };
  }

  if (card.actionType === 'map') {
    return {
      title: 'Mapa del Tesoro',
      desc: 'Mira en secreto una de las 3 cartas de fin boca abajo para descubrir si es el tesoro de oro o una piedra.',
      hint: 'Haz clic en una carta de meta resaltada en azul.',
    };
  }

  return { title: 'Carta', desc: '', hint: '' };
}
