import { JanusType } from '@janus-ts/core/dist/ast';

/**
 * Janus型を人間が読める文字列に変換
 */
export function formatJanusType(type: JanusType): string {
    if (typeof type === 'string') {
        return type; // 旧形式の互換性
    }
    
    switch (type.kind) {
        case 'int':
            return 'int';
        case 'bool':
            return 'bool';
        case 'stack':
            return 'stack';
        case 'array':
            if (typeof type.size === 'bigint') {
                return `int[${type.size}]`;
            } else {
                return 'int[]';
            }
        default:
            return 'unknown';
    }
}
