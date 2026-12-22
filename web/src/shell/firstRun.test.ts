import { expect, it } from 'vitest';
import { ownCompany } from './firstRun';
it('starter templates name the real company', () => {
  expect(ownCompany('"GRAND ONE LLC — Company Driver Packet","DT NATIONAL — Owner Operator Packet","DT NATIONAL TRANSPORTATION LLC","DT National Representative"', 'Bob & "Sons" LLC'))
    .toBe('"Company Driver Packet","Owner Operator Packet","Bob & \\"Sons\\" LLC","Carrier Representative"');
});
