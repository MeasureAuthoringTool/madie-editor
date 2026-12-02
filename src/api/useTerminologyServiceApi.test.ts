import axios from "../api/axios-instance";
import useTerminologyServiceApi, {
  Code,
  CodeStatus,
  TerminologyServiceApi,
} from "./useTerminologyServiceApi";
import { mockServiceConfig } from "../__mocks__/mockServiceConfig";

jest.mock("../api/axios-instance");
const mockedAxios = axios as jest.Mocked<typeof axios>;

jest.mock("@madie/madie-util", () => ({
  useOktaTokens: () => ({
    getAccessToken: () => "test.jwt",
  }),
}));

const mockCode: Code = {
  fhirVersion: "https://test.org/2.40",
  name: "1963-8",
  display: "this is test code",
  codeSystem: "LOINC",
  status: CodeStatus.ACTIVE,
  svsVersion: "2.40",
};

jest.mock("./useServiceConfig", () => ({
  useServiceConfig: () => ({
    terminologyService: {
      baseUrl: "http://mock-base-url",
    },
  }),
}));

describe("TerminologyServiceApi test", () => {
  it("should return an instance of TerminologyServiceApi", async () => {
    mockedAxios.get.mockImplementation((url) => {
      if (url === "/env-config/serviceConfig.json") {
        return Promise.resolve({ data: mockServiceConfig });
      }
    });
    const service: TerminologyServiceApi = useTerminologyServiceApi();
    expect(service).not.toBeNull();
  });

  describe("Code Search tests", () => {
    it("should return a code object for given code and code system", async () => {
      const mockCodeList = [
        {
          code: "8462-4",
          codeSystem: "LOINC",
          oid: "'urn:oid:2.16.840.1.113883.6.1'",
        },
        {
          code: "8480-6",
          codeSystem: "LOINC",
          oid: "'urn:oid:2.16.840.1.113883.6.1'",
        },
      ];

      const mockeCodeDetailsList = [
        {
          name: "8462-4",
          display: "Diastolic blood pressure",
          version: "2.72",
          codeSystem: "LOINC",
          codeSystemOid: "2.16.840.1.113883.6.1",
          status: "ACTIVE",
        },
        {
          name: "8480-6",
          display: "Systolic blood pressure",
          version: "2.72",
          codeSystem: "LOINC",
          codeSystemOid: "2.16.840.1.113883.6.1",
          status: "ACTIVE",
        },
      ];

      mockedAxios.post.mockResolvedValue({
        data: mockeCodeDetailsList,
      } as any);

      const service: TerminologyServiceApi = useTerminologyServiceApi();

      const response = await service.getCodesAndCodeSystems(mockCodeList);

      expect(response.data).toEqual(mockeCodeDetailsList);
      expect(response.data).toHaveLength(2);
    });
  });

  describe("Saved Codes", () => {
    it("should return a code object for given code and code system", async () => {
      mockedAxios.get.mockResolvedValue({
        data: mockCode,
      } as any);

      const service: TerminologyServiceApi = useTerminologyServiceApi();

      const response = await service.getCodeDetails(
        mockCode.name,
        mockCode.codeSystem,
        mockCode.svsVersion
      );

      expect(response.data.name).toEqual(mockCode.name);
      expect(response.data.display).toEqual(mockCode.display);
      expect(response.data.codeSystem).toEqual(mockCode.codeSystem);
      expect(response.data.svsVersion).toEqual(mockCode.svsVersion);
    });
  });

  describe("Code system mapping validation", () => {
    const service = new TerminologyServiceApi(
      "http://mock-base-url",
      () => "test.jwt"
    );

    it("passes the model and code systems to the validation endpoint", async () => {
      mockedAxios.put.mockResolvedValue({
        data: ["unsupported-system"],
      } as any);

      await expect(
        service.validateCodeSystemMapping(["unsupported-system"], "QI-Core")
      ).resolves.toEqual(["unsupported-system"]);
      expect(mockedAxios.put).toHaveBeenCalledWith(
        "http://mock-base-url/terminology/validations/code-system-mapping?model=QI-Core",
        ["unsupported-system"],
        { headers: { Authorization: "Bearer test.jwt" } }
      );
    });
  });

  describe("Code systems last updated", () => {
    const service = new TerminologyServiceApi(
      "http://mock-base-url",
      () => "test.jwt"
    );

    it("should return the last completed code system update job", async () => {
      const lastCompletedJob = {
        status: "COMPLETED",
        completedAt: "2026-11-09T12:00:00Z",
      };
      mockedAxios.get.mockResolvedValue({ data: lastCompletedJob } as any);

      expect(await service.getCodeSystemsLastUpdated()).toEqual(
        lastCompletedJob
      );
      expect(mockedAxios.get).toHaveBeenCalledWith(
        "http://mock-base-url/terminology/code-system-job/last-updated",
        { headers: { Authorization: "Bearer test.jwt" } }
      );
    });

    it("should return undefined when no code system update job has completed", async () => {
      mockedAxios.get.mockResolvedValue({ status: 204, data: "" } as any);

      expect(await service.getCodeSystemsLastUpdated()).toBeUndefined();
    });

    it("should return undefined when the request fails", async () => {
      const consoleSpy = jest
        .spyOn(console, "error")
        .mockImplementation(() => {});
      mockedAxios.get.mockRejectedValue(new Error("fail"));

      expect(await service.getCodeSystemsLastUpdated()).toBeUndefined();
      expect(consoleSpy).toHaveBeenCalledWith(
        "Error retrieving getCodeSystemsLastUpdated: ",
        expect.any(Error)
      );
      consoleSpy.mockRestore();
    });
  });
});
