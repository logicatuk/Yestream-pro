import * as crypto from 'node:crypto';
import {
    buildCanonicalFingerprintInput,
    computeV1Fingerprint,
    formatMacAddressInput,
    isValidKey6,
    isValidMacAddress,
    normalizeMacInput,
    normalizeRawOsId,
    sanitizeKey6Input,
    sha256HexSync,
} from './device-identity';

const nodeSha256 = (msg: string): string =>
    crypto.createHash('sha256').update(msg, 'utf8').digest('hex');

describe('device-identity v1 contract', () => {
    it('rejects empty, short, Android broken ID, all-zero, and placeholder strings', () => {
        expect(normalizeRawOsId(null)).toBeNull();
        expect(normalizeRawOsId(undefined)).toBeNull();
        expect(normalizeRawOsId('   ')).toBeNull();
        expect(normalizeRawOsId('abc')).toBeNull();
        expect(normalizeRawOsId('9774d56d682e549c')).toBeNull();
        expect(normalizeRawOsId('9774D56D682E549C')).toBeNull();
        expect(normalizeRawOsId('00000000-0000-0000-0000-000000000000')).toBeNull();
        expect(normalizeRawOsId('{00000000-0000-0000-0000-000000000000}')).toBeNull();
        expect(normalizeRawOsId('unknown')).toBeNull();
        expect(normalizeRawOsId('NONE')).toBeNull();
        expect(normalizeRawOsId('null')).toBeNull();
    });

    it('normalizes whitespace, curly braces, and casing identically across callers', () => {
        expect(normalizeRawOsId('  {A1B2C3D4-E5F6-7890-1234-567890ABCDEF}  ')).toBe(
            'a1b2c3d4-e5f6-7890-1234-567890abcdef'
        );
        expect(buildCanonicalFingerprintInput('win', 'a1b2c3d4')).toBe(
            'yestream:v1:win:a1b2c3d4'
        );
    });

    it('derives 67-char v1:<sha256> strong fingerprint and enforces weak => null invariant', async () => {
        const strong = await computeV1Fingerprint(
            'macos',
            '  E4F9D0B2-1234-5678-9ABC-DEF012345678 ',
            nodeSha256
        );
        expect(strong.hwidStrength).toBe('strong');
        expect(strong.hardwareFingerprint).toMatch(/^v1:[a-f0-9]{64}$/);
        expect(strong.hardwareFingerprint?.length).toBe(67);

        const weakNullPlatform = await computeV1Fingerprint(null, 'anything', nodeSha256);
        expect(weakNullPlatform).toEqual({
            hardwareFingerprint: null,
            hwidStrength: 'weak',
        });

        const weakInvalidId = await computeV1Fingerprint(
            'android',
            '9774d56d682e549c',
            nodeSha256
        );
        expect(weakInvalidId).toEqual({
            hardwareFingerprint: null,
            hwidStrength: 'weak',
        });
    });

    it('normalizes user-typed MAC strings and formats live MAC / key6 inputs', () => {
        expect(normalizeMacInput('a6f850379520')).toBe('A6:F8:50:37:95:20');
        expect(normalizeMacInput(' a6:f8:50:37:95:20 ')).toBe('A6:F8:50:37:95:20');
        expect(formatMacAddressInput('a6f8z!5037952099')).toBe('A6:F8:50:37:95:20');
        expect(formatMacAddressInput('a1b2c')).toBe('A1:B2:C');
        expect(isValidMacAddress('a6f850379520')).toBe(true);
        expect(isValidMacAddress('AA:7D:24:FB:0C:F3')).toBe(true);
        expect(isValidMacAddress('AA:7D:24:FB:0C')).toBe(false);
        expect(sanitizeKey6Input('12ab34-5678')).toBe('123456');
        expect(isValidKey6('123456')).toBe(true);
        expect(isValidKey6('12345')).toBe(false);
        expect(isValidKey6('12345a')).toBe(false);
    });

    it('matches node crypto SHA-256 identically in pure-JS sha256HexSync fallback', () => {
        const samples = [
            '',
            'abc',
            'yestream:v1:android:9f8e7d6c5b4a3210',
            'yestream:v1:macos:e4f9d0b2-1234-5678-9abc-def012345678',
            'unicode-é-日本語-check',
        ];
        for (const sample of samples) {
            expect(sha256HexSync(sample)).toBe(nodeSha256(sample));
        }
    });
});
