const clamp = (n) => Math.max(0, Math.min(255, Math.round(Number(n) || 0)));

/**
 * Parse a WLED colour: `[r,g,b]`, `[r,g,b,w]`, or a hex string such as `"FF0000"`.
 * Anything else becomes black, matching a write the firmware would ignore rather than reject.
 */
export function parseColor(value) {
    if (typeof value === 'string') {
        const hex = value.trim().replace(/^#/, '');
        if (/^[0-9a-fA-F]{6}$/.test(hex) || /^[0-9a-fA-F]{8}$/.test(hex)) {
            return [
                Number.parseInt(hex.slice(0, 2), 16),
                Number.parseInt(hex.slice(2, 4), 16),
                Number.parseInt(hex.slice(4, 6), 16),
            ];
        }
        return [0, 0, 0];
    }

    if (Array.isArray(value)) {
        return [clamp(value[0]), clamp(value[1]), clamp(value[2])];
    }

    return [0, 0, 0];
}

export function isColor(value) {
    return Array.isArray(value) || (typeof value === 'string' && value.trim() !== '');
}

export { clamp };
