jest.mock('../src/models/Department', () => ({
  create: jest.fn(),
  updateOne: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
}));

jest.mock('../src/utils/departments', () => ({
  isDepartmentRegistered: jest.fn(),
  findDepartmentReferences: jest.fn(),
  findDepartmentReferencesForDirectory: jest.fn(),
  refreshDepartmentDirectory: jest.fn(),
}));

const Department = require('../src/models/Department');
const departmentUtils = require('../src/utils/departments');
const controller = require('../src/controllers/departmentController');

const createResponse = () => {
  const res = {
    status: jest.fn(),
    json: jest.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
};

describe('department controller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    departmentUtils.refreshDepartmentDirectory.mockResolvedValue([]);
    departmentUtils.isDepartmentRegistered.mockReturnValue(false);
    departmentUtils.findDepartmentReferences.mockResolvedValue([]);
    departmentUtils.findDepartmentReferencesForDirectory.mockResolvedValue(new Map());
    Department.updateOne.mockResolvedValue({});
  });

  test('creates a normalized department and generates a usable subject-code prefix', async () => {
    const department = { code: 'AI', name: 'Artificial Intelligence' };
    Department.create.mockResolvedValue(department);
    const res = createResponse();

    await controller.createDepartment({ body: { name: '  Artificial   Intelligence ' } }, res);

    expect(Department.create).toHaveBeenCalledWith({ code: 'AI', name: 'Artificial Intelligence' });
    expect(departmentUtils.refreshDepartmentDirectory).toHaveBeenCalledTimes(2);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ success: true, data: { department } });
  });

  test('avoids prefixes already assigned to existing departments', async () => {
    const department = { code: 'CY', name: 'Cyber Security' };
    Department.create.mockResolvedValue(department);
    const res = createResponse();

    await controller.createDepartment({ body: { name: 'Cyber Security' } }, res);

    expect(Department.create).toHaveBeenCalledWith({ code: 'CY', name: 'Cyber Security' });
    expect(res.status).toHaveBeenCalledWith(201);
  });

  test('rejects duplicate departments before writing to the database', async () => {
    departmentUtils.isDepartmentRegistered.mockReturnValue(true);
    const res = createResponse();

    await controller.createDepartment({ body: { name: 'Information Technology' } }, res);

    expect(Department.create).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(409);
  });

  test('reports the obsolete database index instead of claiming the name already exists', async () => {
    Department.create.mockRejectedValue({
      code: 11000,
      keyPattern: { value: 1 },
      keyValue: { value: null },
    });
    const res = createResponse();

    await controller.createDepartment({ body: { name: 'Artificial Intelligence' } }, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      code: 'LEGACY_DEPARTMENT_INDEX',
      message: expect.stringContaining('obsolete unique index'),
    }));
    expect(res.json.mock.calls[0][0].message).not.toContain('already exists');
  });

  test('reports a generated-code collision separately from a duplicate department name', async () => {
    Department.create.mockRejectedValue({
      code: 11000,
      keyPattern: { code: 1 },
      keyValue: { code: 'AI' },
    });
    const res = createResponse();

    await controller.createDepartment({ body: { name: 'Artificial Intelligence' } }, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      code: 'DEPARTMENT_CODE_CONFLICT',
      message: expect.stringContaining('code "AI"'),
    }));
    expect(res.json.mock.calls[0][0].message).not.toContain('already exists');
  });

  test('rejects an empty department name', async () => {
    const res = createResponse();

    await controller.createDepartment({ body: { name: '  ' } }, res);

    expect(Department.create).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('returns only active departments for shared selectors', async () => {
    const active = { code: 'AI', name: 'Artificial Intelligence', isActive: true };
    const removed = { code: 'CY', name: 'Cyber Security', isActive: false };
    const departments = [active, removed];
    departmentUtils.refreshDepartmentDirectory.mockResolvedValue(departments);
    const res = createResponse();

    await controller.listDepartments({}, res);

    expect(res.json).toHaveBeenCalledWith({ success: true, data: { departments: [active] } });
  });

  test('includes removed departments in the admin directory for restoration', async () => {
    const departments = [
      { code: 'AI', name: 'Artificial Intelligence', isActive: true },
      { code: 'CY', name: 'Cyber Security', isActive: false },
    ];
    departmentUtils.refreshDepartmentDirectory.mockResolvedValue(departments);
    departmentUtils.findDepartmentReferencesForDirectory.mockResolvedValue(new Map([
      ['AI', []],
      ['CY', ['students']],
    ]));
    const res = createResponse();

    await controller.listAllDepartments({}, res);

    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: {
        departments: [
          { ...departments[0], references: [], canDelete: true },
          { ...departments[1], references: ['students'], canDelete: false },
        ],
      },
    });
  });

  test('prevents removing departments that still have linked records', async () => {
    Department.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue({ code: 'AI', name: 'Artificial Intelligence', isActive: true }),
    });
    departmentUtils.findDepartmentReferences.mockResolvedValue(['students']);
    const res = createResponse();

    await controller.deleteDepartment({ params: { code: 'AI' } }, res);

    expect(Department.updateOne).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      data: { references: ['students'] },
    }));
  });

  test('removes unused departments from active selectors without deleting the database record', async () => {
    Department.findOne
      .mockReturnValueOnce({
        lean: jest.fn().mockResolvedValue({ code: 'AI', name: 'Artificial Intelligence', isActive: true }),
      })
      .mockReturnValueOnce({
        lean: jest.fn().mockResolvedValue({ code: 'AI', name: 'Artificial Intelligence', isActive: false }),
      });
    const res = createResponse();

    await controller.deleteDepartment({ params: { code: 'AI' } }, res);

    expect(Department.updateOne).toHaveBeenCalledWith({ code: 'AI' }, { $set: { isActive: false } });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      data: { department: expect.objectContaining({ isActive: false }) },
    }));
  });

  test('restores a removed department', async () => {
    Department.findOne
      .mockReturnValueOnce({
        lean: jest.fn().mockResolvedValue({ code: 'AI', name: 'Artificial Intelligence', isActive: false }),
      })
      .mockReturnValueOnce({
        lean: jest.fn().mockResolvedValue({ code: 'AI', name: 'Artificial Intelligence', isActive: true }),
      });
    const res = createResponse();

    await controller.restoreDepartment({ params: { code: 'AI' } }, res);

    expect(Department.updateOne).toHaveBeenCalledWith({ code: 'AI' }, { $set: { isActive: true } });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      data: { department: expect.objectContaining({ isActive: true }) },
    }));
  });
});