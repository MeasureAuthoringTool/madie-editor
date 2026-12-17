import axios from "../api/axios-instance";
import { ServiceConfig } from "../api/ServiceContext";
import { useServiceConfig } from "../api/useServiceConfig";
import { ElmTranslationError } from "../api/useQdmElmTranslationServiceApi";
import useTerminologyServiceApi, {
  ValueSet,
} from "../api/useTerminologyServiceApi";
import GetValueSetErrors from "./valuesetValidation";
import CqlValueSet from "@madie/cql-antlr-parser/dist/src/dto/CqlValueSet";

const mockServiceConfig: ServiceConfig = {
  elmTranslationService: {
    baseUrl: "elm-translator.com",
  },
  terminologyService: {
    baseUrl: "terminology-service.com",
  },
};

const mockTerminologyApi = {
  getValueSet: jest.fn(),
};

jest.mock("../api/useServiceConfig", () => ({
  useServiceConfig: jest.fn(() => mockServiceConfig),
}));

jest.mock("../api/useTerminologyServiceApi", () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock("../api/useOktaTokens", () => ({
  __esModule: true,
  default: jest.fn(() => ({
    getAccessToken: () => "test.jwt",
    getOidFromString: (oid) => oid.split("ValueSet/")[1],
  })),
}));

jest.mock("../api/axios-instance");
const mockedAxios = axios as jest.Mocked<typeof axios>;

const cqlValueset: CqlValueSet[] = [
  {
    text: "valueset \"ONC Administrative Sex\": 'http://cts.nlm.nih.gov/fhir/ValueSet/2.16.840.1.113762.1.4.1'",
    start: { line: 13, position: 0 },
    stop: { line: 13, position: 96 },
    name: '"ONC Administrative Sex"',
    url: "'http://cts.nlm.nih.gov/fhir/ValueSet/2.16.840.1.113762.1.4.1'",
    hits: 0,
  },
];

const qicoreCqlValuesetWithIncorrectUrl: CqlValueSet[] = [
  {
    ...cqlValueset[0],
    url: "'http://cts.nlm.nih.gov/otherfhir/ValueSet/2.16.840.1.113762.1.4.1'",
  },
];

const qdmCqlValuesetWithIncorrectUrl: CqlValueSet[] = [
  {
    text: "valueset \"Falls Screening\": 'urn:oid:2.16.840.1.113883.3.464.1003.118.12.1028'",
    start: { line: 41, position: 0 },
    stop: { line: 41, position: 77 },
    name: '"Falls Screening"',
    url: "'otherurn:oid:2.16.840.1.113883.3.464.1003.118.12.1028'",
    hits: 0,
  },
];

const invalidValueSets: CqlValueSet[] = [
  {
    text: "valueset \"HPV Test\": ''",
    start: { line: 9, position: 0 },
    stop: { line: 9, position: 22 },
    name: '"HPV Test"',
    url: "''",
    hits: 0,
  },
  {
    text: "valueset \"ONC Administrative Sex\": 'ValueSet/1.2.3.4'",
    start: { line: 11, position: 0 },
    stop: { line: 11, position: 29 },
    name: '"ONC Administrative Sex"',
    url: "'ValueSet/1.2.3.4'",
    hits: 0,
  },
];

const fhirValueset: ValueSet = {
  resourceType: "ValueSet",
  id: "1-96",
  url: "http://testurl.com",
  status: "active",
  errorMsg: "",
};

describe("Value Set validation", () => {
  const dataModel = "FHIR";

  beforeEach(() => {
    (useTerminologyServiceApi as jest.Mock).mockReturnValue(mockTerminologyApi);
    jest.clearAllMocks();
  });

  it("should retrieve the service url", async () => {
    const actual = useServiceConfig();
    expect(actual).toBe(mockServiceConfig);
  });

  it("get value set no error", async () => {
    mockTerminologyApi.getValueSet.mockResolvedValue([fhirValueset]);

    const valuesetErrors = await GetValueSetErrors(
      cqlValueset,
      true,
      dataModel,
      mockTerminologyApi
    );
    expect(valuesetErrors.length).toBe(0);
  });

  it("get value set url is not in correct format error for QICore", async () => {
    mockTerminologyApi.getValueSet.mockResolvedValue(fhirValueset);

    const valuesetErrors = await GetValueSetErrors(
      qicoreCqlValuesetWithIncorrectUrl,
      true,
      "QICore",
      mockTerminologyApi
    );
    expect(valuesetErrors.length).toBe(1);
  });

  it("get value set url is not in correct format error for QDM", async () => {
    mockTerminologyApi.getValueSet.mockResolvedValue(fhirValueset);

    const valuesetErrors = await GetValueSetErrors(
      qdmCqlValuesetWithIncorrectUrl,
      true,
      "QDM",
      mockTerminologyApi
    );

    expect(valuesetErrors.length).toBe(1);
  });

  it("get value set null input", async () => {
    const valuesetErrors = await GetValueSetErrors(
      null,
      true,
      dataModel,
      mockTerminologyApi
    );
    expect(valuesetErrors).toEqual([]);
  });

  it("get value set with error", async () => {
    mockTerminologyApi.getValueSet.mockResolvedValue({
      errorMsg: "Value set not found for oid = '' location = 9:0-9:22",
    });

    const valuesetErrors = await GetValueSetErrors(
      invalidValueSets,
      true,
      dataModel,
      mockTerminologyApi
    );

    expect(valuesetErrors.length).toBe(4);
    expect(valuesetErrors).toContainEqual(
      expect.objectContaining({
        message: "Value set not found for oid = '' location = 9:0-9:22",
      })
    );
  });

  it("get value set when user is not logged in to UMLS", async () => {
    mockTerminologyApi.getValueSet.mockResolvedValue({
      errorMsg: null,
    });

    const valuesetErrors = await GetValueSetErrors(
      cqlValueset,
      false,
      dataModel,
      mockTerminologyApi
    );

    expect(valuesetErrors.length).toBe(0);
  });

  it.each([
    ["retired", true, true],
    ["retired", false, false],
    ["active", true, false],
  ])(
    "validates status %s with draft %s",
    async (status, isMeasureDraft, expectError) => {
      mockTerminologyApi.getValueSet.mockResolvedValue([
        {
          ...fhirValueset,
          status,
        },
      ]);

      const errors = await GetValueSetErrors(
        cqlValueset,
        true,
        dataModel,
        mockTerminologyApi,
        isMeasureDraft
      );

      expect(errors).toEqual(
        expectError
          ? [
              {
                startLine: 13,
                startChar: 0,
                endLine: 13,
                endChar: 96,
                errorSeverity: "Error",
                errorType: "VSAC",
                message: "retired value sets are not allowed",
                targetIncludeLibraryId: "",
                targetIncludeLibraryVersionId: "",
                type: "ValueSet",
              },
            ]
          : []
      );
    }
  );

  it("accepts an empty result array", async () => {
    mockTerminologyApi.getValueSet.mockResolvedValue([]);

    expect(
      await GetValueSetErrors(
        cqlValueset,
        true,
        dataModel,
        mockTerminologyApi,
        true
      )
    ).toEqual([]);
  });

  it("preserves URL and retrieval errors when a retired value set is returned", async () => {
    mockTerminologyApi.getValueSet.mockResolvedValue({
      ...fhirValueset,
      status: "retired",
      errorMsg: "retrieval error",
    });

    const errors = await GetValueSetErrors(
      qicoreCqlValuesetWithIncorrectUrl,
      true,
      dataModel,
      mockTerminologyApi,
      true
    );

    expect(errors.map((error) => error.message)).toEqual([
      expect.stringContaining("is not a valid URL"),
      "retrieval error",
      "retired value sets are not allowed",
    ]);
  });
});
