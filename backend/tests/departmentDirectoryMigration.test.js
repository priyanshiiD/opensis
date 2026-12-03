jest.mock('../src/models/Department', () => ({
  schema: {
    paths: {
      code: {},
      name: {},
      aliases: {},
      isActive: {},
      createdAt: {},
      updatedAt: {},
    },
    indexes: () => [[{ code: 1 }, { unique: true }]],
  },
  collection: {
    indexes: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    updateOne: jest.fn(),
    updateMany: jest.fn(),
    deleteOne: jest.fn(),
    dropIndex: jest.fn(),
  },
  updateOne: jest.fn(),
  find: jest.fn(),
  createIndexes: jest.fn(),
}));

jest.mock('../src/models/Faculty', () => ({ distinct: jest.fn().mockResolvedValue([]) }));
jest.mock('../src/models/Student', () => ({ distinct: jest.fn().mockResolvedValue([]) }));
jest.mock('../src/models/Subject', () => ({ distinct: jest.fn().mockResolvedValue([]) }));
jest.mock('../src/models/Lab', () => ({ distinct: jest.fn().mockResolvedValue([]) }));
jest.mock('../src/models/Section', () => ({ distinct: jest.fn().mockResolvedValue([]) }));

const Department = require('../src/models/Department');
const {
  refreshDepartmentDirectory,
  initializeDepartmentDirectory,
} = require('../src/utils/departments');

describe('legacy department index migration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Department.collection.indexes.mockResolvedValue([
      { name: '_id_', key: { _id: 1 } },
      { name: 'value_1', key: { value: 1 }, unique: true },
      { name: 'normalizedValue_1', key: { normalizedValue: 1 }, unique: true },
      { name: 'normalizedLabel_1', key: { normalizedLabel: 1 }, unique: true },
    ]);
    Department.collection.find.mockReturnValue({
      toArray: jest.fn().mockResolvedValue([{
        _id: 'legacy-department',
        value: 'IT',
        label: 'Information Technology',
      }]),
    });
    Department.collection.findOne.mockResolvedValue(null);
    Department.collection.updateOne.mockResolvedValue({});
    Department.collection.updateMany.mockResolvedValue({});
    Department.collection.deleteOne.mockResolvedValue({});
    Department.collection.dropIndex.mockResolvedValue({});
    Department.updateOne.mockResolvedValue({});
    Department.createIndexes.mockResolvedValue({});
    Department.find.mockReturnValue({
      sort: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([]),
      }),
    });
  });

  test('migrates legacy value records and drops obsolete unique indexes before seeding', async () => {
    await refreshDepartmentDirectory();

    expect(Department.collection.updateOne).toHaveBeenCalledWith(
      { _id: 'legacy-department' },
      { $set: { code: 'IT', name: 'Information Technology', aliases: ['IT'] } },
    );
    expect(Department.collection.dropIndex).toHaveBeenCalledWith('value_1');
    expect(Department.collection.dropIndex).toHaveBeenCalledWith('normalizedValue_1');
    expect(Department.collection.dropIndex).toHaveBeenCalledWith('normalizedLabel_1');
    expect(Department.updateOne).toHaveBeenCalled();
  });

  test('migrates a normalized-value-only department before dropping its obsolete index', async () => {
    Department.collection.indexes.mockResolvedValue([
      { name: '_id_', key: { _id: 1 } },
      { name: 'normalizedValue_1', key: { normalizedValue: 1 }, unique: true },
    ]);
    Department.collection.find.mockReturnValue({
      toArray: jest.fn().mockResolvedValue([{
        _id: 'legacy-ai-department',
        name: 'Artificial Intelligence',
        normalizedValue: 'artificial intelligence',
      }]),
    });

    await refreshDepartmentDirectory();

    expect(Department.collection.updateOne).toHaveBeenCalledWith(
      { _id: 'legacy-ai-department' },
      {
        $set: {
          code: 'ARTI',
          name: 'Artificial Intelligence',
          aliases: ['artificial intelligence'],
        },
      },
    );
    expect(Department.collection.dropIndex).toHaveBeenCalledWith('normalizedValue_1');
  });

  test('migrates a normalized-label-only department before dropping its obsolete index', async () => {
    Department.collection.indexes.mockResolvedValue([
      { name: '_id_', key: { _id: 1 } },
      { name: 'normalizedLabel_1', key: { normalizedLabel: 1 }, unique: true },
    ]);
    Department.collection.find.mockReturnValue({
      toArray: jest.fn().mockResolvedValue([{
        _id: 'legacy-ai-department',
        normalizedLabel: 'artificial intelligence',
      }]),
    });

    await refreshDepartmentDirectory();

    expect(Department.collection.updateOne).toHaveBeenCalledWith(
      { _id: 'legacy-ai-department' },
      {
        $set: {
          code: 'ARTI',
          name: 'artificial intelligence',
          aliases: ['artificial intelligence'],
        },
      },
    );
    expect(Department.collection.dropIndex).toHaveBeenCalledWith('normalizedLabel_1');
    expect(Department.collection.updateMany).toHaveBeenCalledWith(
      {
        $or: [
          { value: { $exists: true } },
          { normalizedValue: { $exists: true } },
          { normalizedLabel: { $exists: true } },
          { label: { $exists: true } },
        ],
      },
      {
        $unset: {
          value: '',
          normalizedValue: '',
          normalizedLabel: '',
          label: '',
        },
      },
    );
  });

  test('migrates legacy rows even when the obsolete unique index was already removed', async () => {
    Department.collection.indexes.mockResolvedValue([{ name: '_id_', key: { _id: 1 } }]);
    Department.collection.find.mockReturnValue({
      toArray: jest.fn().mockResolvedValue([{
        _id: 'legacy-ai-department',
        name: 'Artificial Intelligence',
        normalizedValue: 'artificial intelligence',
      }]),
    });

    await refreshDepartmentDirectory();

    expect(Department.collection.updateOne).toHaveBeenCalledWith(
      { _id: 'legacy-ai-department' },
      expect.objectContaining({ $set: expect.objectContaining({ code: 'ARTI' }) }),
    );
    expect(Department.collection.dropIndex).not.toHaveBeenCalled();
  });

  test('creates the department code index after startup migration', async () => {
    await initializeDepartmentDirectory();

    expect(Department.createIndexes).toHaveBeenCalledTimes(1);
  });
});
